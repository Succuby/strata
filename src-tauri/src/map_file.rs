//! Opening, creating and copying map files without ever losing the file that was there.
use rusqlite::{Connection, OpenFlags};
use std::{fs, path::{Path, PathBuf}};

const APP_ID: i32 = 0x5354_5241; // "STRA", stored in the file header
const VERSION: i32 = 1;
const NOT_A_MAP: &str = "That file is not a Strata map, so it was left untouched.";
type Res<T> = Result<T, String>;
fn e(x: impl std::fmt::Display) -> String { x.to_string() }

/// Look at a file without changing it.
fn check(path: &Path) -> Res<()> {
    if !path.is_file() { return Err(format!("There is no file at {}", path.display())); }
    let db = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(e)?;
    let get = |n: &str| db.pragma_query_value(None, n, |r| r.get::<_, i32>(0)).map_err(|_| NOT_A_MAP.to_string());
    if get("application_id")? != APP_ID { return Err(NOT_A_MAP.into()); }
    if get("user_version")? > VERSION { return Err("That map was made by a newer version of Strata.".into()); }
    Ok(())
}

pub fn same(a: &Path, b: &Path) -> bool { matches!((a.canonicalize(), b.canonicalize()), (Ok(x), Ok(y)) if x == y) }

/// Build the file next to `path`, then move it into place. A failure leaves the old file
/// as it was, and an existing file is replaced only if it is itself a map.
fn put_in_place(path: &Path, make: impl FnOnce(&Path) -> Res<()>) -> Res<()> {
    if path.exists() { check(path)?; }
    let mut tmp = path.as_os_str().to_owned();
    tmp.push(format!(".{}.tmp", std::process::id()));
    let tmp = PathBuf::from(tmp);
    let _ = fs::remove_file(&tmp);
    let done = make(&tmp).and_then(|_| fs::rename(&tmp, path).map_err(e));
    if done.is_err() { let _ = fs::remove_file(&tmp); }
    done
}

pub fn open(path: &Path) -> Res<Connection> {
    check(path)?;
    let c = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_WRITE).map_err(e)?;
    c.busy_timeout(std::time::Duration::from_secs(4)).map_err(e)?;
    Ok(c)
}

pub fn create(path: &Path) -> Res<Connection> {
    put_in_place(path, |tmp| Connection::open(tmp).and_then(|c| c.execute_batch(&format!(
        "PRAGMA journal_mode=DELETE; PRAGMA application_id={APP_ID}; PRAGMA user_version={VERSION};
         CREATE TABLE kv(k TEXT PRIMARY KEY, v TEXT NOT NULL);
         CREATE TABLE doc(id TEXT PRIMARY KEY, v TEXT NOT NULL);
         CREATE TABLE pdf(id TEXT PRIMARY KEY, bytes BLOB NOT NULL);"
    ))).map_err(e))?;
    open(path)
}

pub fn copy(from: &Connection, path: &Path) -> Res<Connection> {
    put_in_place(path, |tmp| from.execute("VACUUM INTO ?1", [tmp.to_string_lossy()]).map(|_| ()).map_err(e))?;
    open(path)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn dir(n: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("strata-test-{}-{n}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }
    fn put(c: &Connection, v: &str) { c.execute("INSERT INTO kv VALUES('a',?1)", [v]).unwrap(); }
    fn get(c: &Connection) -> String { c.query_row("SELECT v FROM kv WHERE k='a'", [], |r| r.get(0)).unwrap() }

    #[test]
    fn round_trip_and_copy_over_another_map() {
        let d = dir("copy");
        let a = create(&d.join("Mémoire's a.strata")).unwrap();
        put(&a, "A");
        put(&create(&d.join("b.strata")).unwrap(), "B");
        assert_eq!(get(&copy(&a, &d.join("b.strata")).unwrap()), "A");
        assert_eq!(get(&open(&d.join("Mémoire's a.strata")).unwrap()), "A");
        assert_eq!(fs::read_dir(&d).unwrap().count(), 2, "no temporary files stay behind");
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn foreign_files_are_never_opened_or_replaced() {
        let d = dir("foreign");
        fs::write(d.join("essay.strata"), "my essay, long enough to look like something real").unwrap();
        fs::write(d.join("empty.strata"), "").unwrap();
        Connection::open(d.join("other.strata")).unwrap().execute_batch("CREATE TABLE t(a)").unwrap();
        let map = create(&d.join("m.strata")).unwrap();
        for n in ["essay", "empty", "other"] {
            let p = d.join(format!("{n}.strata"));
            let before = fs::read(&p).unwrap();
            assert!(open(&p).is_err() && create(&p).is_err() && copy(&map, &p).is_err(), "{n}");
            assert_eq!(fs::read(&p).unwrap(), before, "{n}");
        }
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn a_failed_save_keeps_the_old_map() {
        let d = dir("fail");
        let p = d.join("a.strata");
        put(&create(&p).unwrap(), "old");
        assert!(put_in_place(&p, |t| { fs::write(t, "half").unwrap(); Err("disk full".into()) }).is_err());
        assert_eq!(get(&open(&p).unwrap()), "old");
        assert_eq!(fs::read_dir(&d).unwrap().count(), 1);
        let _ = fs::remove_dir_all(&d);
    }
}
