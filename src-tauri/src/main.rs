// Strata's native side: one window, and one map file (SQLite) holding the notes,
// the links and the original PDFs. Only library.rs uses the network.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod library;
mod map_file;

use rusqlite::{params, Connection, OptionalExtension};
use std::{fs, path::{Path, PathBuf}, sync::Mutex};
use tauri::{ipc::{InvokeBody, Request, Response}, Manager, State};

struct Db(Mutex<Option<(PathBuf, Connection)>>);
type Res<T> = Result<T, String>;
fn e(x: impl std::fmt::Display) -> String { x.to_string() }

fn pointer(app: &tauri::AppHandle) -> Res<PathBuf> {
    let d = app.path().app_data_dir().map_err(e)?;
    fs::create_dir_all(&d).map_err(e)?;
    Ok(d.join("last-map.txt"))
}

fn with<T>(db: &State<Db>, f: impl FnOnce(&mut Connection) -> rusqlite::Result<T>) -> Res<T> {
    let mut g = db.0.lock().map_err(e)?;
    let (_, c) = g.as_mut().ok_or("No map is open")?;
    f(c).map_err(e)
}

/// Opens a map. With no path: the last one used, or a new one in the app's own folder.
#[tauri::command(async)]
fn map_open(app: tauri::AppHandle, db: State<Db>, path: Option<String>, create: bool) -> Res<serde_json::Value> {
    let ptr = pointer(&app)?;
    let default = ptr.with_file_name("My map.strata");
    let named = path.clone();
    let target = match path {
        Some(p) => PathBuf::from(p),
        None => fs::read_to_string(&ptr).ok().map(|s| PathBuf::from(s.trim())).filter(|p| p.is_file()).unwrap_or(default),
    };
    let mut g = db.0.lock().map_err(e)?;
    if create && g.as_ref().is_some_and(|(p, _)| map_file::same(p, &target)) { return Err("That map is open right now. Choose another name.".into()); }
    let fresh = create || (named.is_none() && !target.exists());
    let c = if fresh { map_file::create(&target)? } else { map_file::open(&target)? };
    let docs: Vec<String> = c.prepare("SELECT v FROM doc ORDER BY rowid").map_err(e)?
        .query_map([], |r| r.get(0)).map_err(e)?.collect::<rusqlite::Result<_>>().map_err(e)?;
    let kv: Vec<(String, String)> = c.prepare("SELECT k, v FROM kv").map_err(e)?
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?))).map_err(e)?.collect::<rusqlite::Result<_>>().map_err(e)?;
    let _ = fs::write(&ptr, target.to_string_lossy().as_bytes());
    let out = serde_json::json!({ "path": target.to_string_lossy(), "docs": docs, "kv": kv.into_iter().collect::<std::collections::HashMap<_, _>>() });
    *g = Some((target, c));
    Ok(out)
}

/// Writes a copy of the open map to a new file and carries on in that copy.
#[tauri::command(async)]
fn map_save_as(app: tauri::AppHandle, db: State<Db>, path: String) -> Res<()> {
    let target = PathBuf::from(&path);
    let mut g = db.0.lock().map_err(e)?;
    let (cur, c) = g.as_mut().ok_or("No map is open")?;
    if map_file::same(cur, &target) { return Ok(()); }
    let n = map_file::copy(c, &target)?;
    fs::write(pointer(&app)?, path.as_bytes()).map_err(e)?;
    *g = Some((target, n));
    Ok(())
}

#[tauri::command(async)]
fn kv_set(db: State<Db>, k: String, v: String) -> Res<()> {
    with(&db, |c| c.execute("INSERT INTO kv VALUES(?1,?2) ON CONFLICT(k) DO UPDATE SET v=?2", params![k, v]).map(|_| ()))
}

#[tauri::command(async)]
fn doc_set(db: State<Db>, id: String, v: String) -> Res<()> {
    with(&db, |c| c.execute("INSERT INTO doc VALUES(?1,?2) ON CONFLICT(id) DO UPDATE SET v=?2", params![id, v]).map(|_| ()))
}

#[tauri::command(async)]
fn doc_del(db: State<Db>, id: String) -> Res<()> {
    with(&db, |c| {
        let t = c.transaction()?;
        t.execute("DELETE FROM doc WHERE id=?1", [&id])?;
        t.execute("DELETE FROM pdf WHERE id=?1", [&id])?;
        t.commit()
    })?;
    with(&db, |c| c.execute_batch("VACUUM"))
}

#[tauri::command(async)]
fn pdf_set(db: State<Db>, req: Request) -> Res<()> {
    let id = req.headers().get("doc-id").and_then(|h| h.to_str().ok()).ok_or("missing id")?.to_string();
    let InvokeBody::Raw(b) = req.body() else { return Err("expected bytes".into()) };
    with(&db, |c| c.execute("INSERT OR REPLACE INTO pdf VALUES(?1,?2)", params![id, b]).map(|_| ()))
}

#[tauri::command(async)]
fn pdf_get(db: State<Db>, id: String) -> Res<Response> {
    with(&db, |c| c.query_row("SELECT bytes FROM pdf WHERE id=?1", [id], |r| r.get::<_, Vec<u8>>(0)).optional())?
        .map(Response::new).ok_or("The original file is not stored in this map.".into())
}

/// Reads a document the user picked or dropped. Only document types are allowed.
#[tauri::command(async)]
fn file_read(path: String) -> Res<Response> {
    let ok = Path::new(&path).extension().and_then(|x| x.to_str()).is_some_and(|x| ["pdf", "txt", "md"].contains(&x.to_ascii_lowercase().as_str()));
    if !ok { return Err("Only PDF, TXT and MD files can be added.".into()); }
    fs::read(&path).map(Response::new).map_err(e)
}

/// Writes an export to a place the user picked in the save dialog.
#[tauri::command(async)]
fn file_write(path: String, text: String) -> Res<()> {
    let ok = Path::new(&path).extension().and_then(|x| x.to_str()).is_some_and(|x| ["md", "txt", "jsonl", "graphml"].contains(&x.to_ascii_lowercase().as_str()));
    if !ok { return Err("Unsupported export type.".into()); }
    fs::write(&path, text).map_err(e)
}

/// Saves a stored PDF to a place the user picked in the save dialog.
#[tauri::command(async)]
fn pdf_export(db: State<Db>, id: String, path: String) -> Res<()> {
    if !Path::new(&path).extension().is_some_and(|x| x.eq_ignore_ascii_case("pdf")) { return Err("The file name must end in .pdf.".into()); }
    let b = with(&db, |c| c.query_row("SELECT bytes FROM pdf WHERE id=?1", [id], |r| r.get::<_, Vec<u8>>(0)))?;
    fs::write(&path, b).map_err(e)
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(w) = app.get_webview_window("main") { let _ = w.unminimize(); let _ = w.set_focus(); }
        }))
        .plugin(tauri_plugin_dialog::init())
        .manage(Db(Mutex::new(None)))
        .invoke_handler(tauri::generate_handler![map_open, map_save_as, kv_set, doc_set, doc_del, pdf_set, pdf_get, file_read, file_write, pdf_export, library::book_get, library::book_stop, library::book_search])
        .run(tauri::generate_context!())
        .expect("Strata could not start");
}
