// The only part of Strata that uses the internet, and only when someone searches or downloads in the Library.
// The page can never pass a web address: it names a book, and the address is worked out here.
use serde_json::{json, Value};
use std::{collections::HashMap, io::Read, sync::{atomic::{AtomicU64, Ordering}, LazyLock}, time::Duration};
use tauri::ipc::{Channel, Response};
use ureq::{http, tls::{RootCerts, TlsConfig, TlsProvider}, Agent, Body};

type Res<T> = Result<T, String>;
const MAX: u64 = 400 << 20;
static FILES: LazyLock<HashMap<String, String>> = LazyLock::new(|| serde_json::from_str(include_str!("../library/files.json")).expect("library list"));
static STOPS: AtomicU64 = AtomicU64::new(0);
static NET: LazyLock<Agent> = LazyLock::new(|| Agent::config_builder()
    // Windows' own TLS and certificates, so it works wherever the browser works.
    .tls_config(TlsConfig::builder().provider(TlsProvider::NativeTls).root_certs(RootCerts::PlatformVerifier).build())
    .user_agent("Strata/0.2 (+https://bootybay.quest)").max_redirects(8)
    .timeout_connect(Some(Duration::from_secs(20))).timeout_recv_response(Some(Duration::from_secs(45)))
    .build().into());

fn enc(s: &str) -> String {
    s.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-._~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}
fn slug(s: &str) -> bool { !s.is_empty() && s.len() <= 101 && s.as_bytes()[0].is_ascii_alphanumeric() && s.bytes().all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b)) }

fn get(url: &str) -> Res<http::Response<Body>> {
    NET.get(url).call().map_err(|e| match e {
        ureq::Error::StatusCode(404 | 410) => "The library no longer has this file.".into(),
        ureq::Error::StatusCode(c) => format!("The library answered with error {c}. Try again later."),
        _ => "The library could not be reached. Check your internet connection.".to_string(),
    })
}
fn get_json(url: &str) -> Res<Value> {
    let mut r = get(url)?;
    let s = r.body_mut().with_config().limit(40 << 20).read_to_string().map_err(|_| "The library sent an unreadable answer.")?;
    serde_json::from_str(&s).map_err(|_| "The library sent an unreadable answer.".into())
}

fn download(url: &str, pdf: bool, on: &Channel<(u64, u64)>, turn: u64) -> Res<Vec<u8>> {
    let r = get(url)?;
    let total = r.headers().get("content-length").and_then(|v| v.to_str().ok()).and_then(|v| v.parse().ok()).unwrap_or(0);
    if total > MAX { return Err("This book is larger than 400 MB.".into()); }
    let (mut rd, mut out, mut buf, mut told) = (r.into_body().into_reader(), Vec::with_capacity(total as usize), vec![0u8; 64 << 10], 0u64);
    loop {
        if STOPS.load(Ordering::Relaxed) != turn { return Err("Stopped.".into()); }
        let n = rd.read(&mut buf).map_err(|_| "The download was cut off. Try again.")?;
        if n == 0 { break; }
        out.extend_from_slice(&buf[..n]);
        let len = out.len() as u64;
        if len > MAX { return Err("This book is larger than 400 MB.".into()); }
        if len - told > 200_000 { told = len; let _ = on.send((len, total)); }
    }
    if total > 0 && (out.len() as u64) < total { return Err("The download was cut off. Try again.".into()); }
    if pdf && !out[..out.len().min(1024)].windows(5).any(|w| w == b"%PDF-") { return Err("The library sent a web page instead of the book.".into()); }
    Ok(out)
}

/// A PDF, or for Project Gutenberg the plain text that the page then typesets.
#[tauri::command(async)]
pub fn book_get(kind: String, id: String, on: Channel<(u64, u64)>) -> Res<Response> {
    let turn = STOPS.load(Ordering::Relaxed);
    let bad = || "This book is not in the library.".to_string();
    let bytes = match kind.as_str() {
        "f" => {
            let u = FILES.get(&id).ok_or_else(bad)?;
            // "id_" asks the Wayback Machine for the original file, not its viewer page.
            let first = match u.split_once("web.archive.org/web/").and_then(|(_, r)| r.split_once('/')) {
                Some((t, rest)) => format!("https://web.archive.org/web/{}id_/{rest}", t.trim_end_matches(|c: char| !c.is_ascii_digit())),
                None => u.clone(),
            };
            match download(&first, true, &on, turn) {
                Err(e) if e != "Stopped." && !u.contains("web.archive.org/") => download(&format!("https://web.archive.org/web/2id_/{u}"), true, &on, turn).map_err(|x| if x == "Stopped." { x } else { e })?,
                r => r?,
            }
        }
        "db" => {
            if !slug(&id) { return Err(bad()); }
            let j = get_json(&format!("https://www.dbooks.org/api/book/{id}"))?;
            let u = j["download"].as_str().filter(|u| u.starts_with("https://www.dbooks.org/")).ok_or_else(bad)?;
            download(u, true, &on, turn)?
        }
        "pg" => {
            let n: u32 = id.parse().map_err(|_| bad())?;
            download(&format!("https://gutenberg.pglaf.org/cache/epub/{n}/pg{n}.txt"), false, &on, turn)?
        }
        "ia" => {
            let mut found = None;
            for item in id.split('|').filter(|x| slug(x)).take(8) {
                if STOPS.load(Ordering::Relaxed) != turn { return Err("Stopped.".into()); }
                let Ok(j) = get_json(&format!("https://archive.org/metadata/{item}")) else { continue };
                let m = &j["metadata"];
                if j["is_dark"] == json!(true) || m["mediatype"] != json!("texts") || m["access-restricted-item"] == json!("true") { continue; }
                let mut all: Vec<_> = j["files"].as_array().into_iter().flatten()
                    .filter(|f| f["private"] != json!("true") && f["name"].as_str().is_some_and(|n| n.to_ascii_lowercase().ends_with(".pdf"))).collect();
                all.sort_by_key(|f| !f["format"].as_str().unwrap_or("").contains("Text PDF")); // with a text layer first
                if let Some(f) = all.first() { found = Some(format!("https://archive.org/download/{item}/{}", f["name"].as_str().unwrap().split('/').map(enc).collect::<Vec<_>>().join("/"))); break; }
            }
            download(&found.ok_or("This book has no PDF that is free to download.")?, true, &on, turn)?
        }
        _ => return Err(bad()),
    };
    Ok(Response::new(bytes))
}

#[tauri::command]
pub fn book_stop() { STOPS.fetch_add(1, Ordering::Relaxed); }

/// Searches Open Library for books anyone may download.
#[tauri::command(async)]
pub fn book_search(q: String, lang: String, page: u32) -> Res<Value> {
    let clean: String = q.chars().map(|c| if c.is_alphanumeric() || c == '\'' { c } else { ' ' }).take(200).collect::<String>().to_lowercase();
    let mut query = format!("{} ebook_access:public", clean.trim());
    if lang.len() == 3 && lang.bytes().all(|b| b.is_ascii_lowercase()) { query += &format!(" language:{lang}"); }
    let j = get_json(&format!("https://openlibrary.org/search.json?q={}&page={}&limit=20&fields=key,title,author_name,first_publish_year,ia,subject,language", enc(&query), page.max(1)))?;
    let books: Vec<Value> = j["docs"].as_array().into_iter().flatten().filter_map(|d| {
        let ids: Vec<&str> = d["ia"].as_array()?.iter().filter_map(Value::as_str).filter(|x| slug(x)).take(8).collect();
        if ids.is_empty() { return None; }
        let list = |k: &str, n| d[k].as_array().into_iter().flatten().filter_map(Value::as_str).take(n).collect::<Vec<_>>().join(", ");
        Some(json!(["ia", ids.join("|"), d["title"].as_str()?, list("author_name", 3), if lang.is_empty() { "" } else { &lang }, list("subject", 1), d["first_publish_year"].as_i64().unwrap_or(0), 0]))
    }).collect();
    Ok(json!({ "total": j["numFound"], "more": page as u64 * 20 < j["numFound"].as_u64().unwrap_or(0), "books": books }))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn names_only_never_addresses() {
        assert!(FILES.len() > 500 && FILES.values().all(|u| u.starts_with("http")));
        assert!(slug("prideprejudice00aust") && !slug("../x") && !slug("a/b") && !slug("") && !slug("https://x.y"));
        assert_eq!(enc("a b/é"), "a%20b%2F%C3%A9");
    }
}
