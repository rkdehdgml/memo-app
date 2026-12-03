//! 메모 저장소: 폴더 트리, 원자적 읽기·쓰기, 휴지통. 모든 경로 인자는 `safe`를 거친다.
use crate::error::{Result, StoreError};
use crate::safe::{resolve_rel, validate_name};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, MutexGuard};

/// 저장소를 바꾸는 모든 작업을 한 줄로 세운다. 검사와 이동 사이에 앱 안의 다른 호출이 끼어들지 못하게 한다.
static MUTATE: Mutex<()> = Mutex::new(());

pub fn lock() -> MutexGuard<'static, ()> {
    MUTATE.lock().unwrap_or_else(|p| p.into_inner())
}

pub const EXT: &str = ".note.json";
pub const VERSION: u32 = 1;
const TRASH: &str = ".trash";

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Folder,
    Note,
}

#[derive(Serialize, Clone, Debug)]
pub struct TreeNode {
    pub name: String,
    pub path: String,
    pub kind: Kind,
    pub children: Vec<TreeNode>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct NoteFile {
    pub version: u32,
    pub title: String,
    pub updated_at: String,
    pub doc: Value,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct TrashItem {
    pub id: String,
    pub name: String,
    pub original: String,
    pub deleted_at: String,
}

fn now() -> String {
    chrono::Utc::now().to_rfc3339()
}

fn rel_of(root: &Path, p: &Path) -> String {
    p.strip_prefix(root)
        .map(|r| r.components().map(|c| c.as_os_str().to_string_lossy().into_owned()).collect::<Vec<_>>().join("/"))
        .unwrap_or_default()
}

fn empty_doc() -> Value {
    json!({ "type": "doc", "content": [{ "type": "paragraph" }] })
}

// ---------- 트리 ----------

pub fn list_tree(root: &Path) -> Result<Vec<TreeNode>> {
    fn walk(root: &Path, dir: &Path) -> Result<Vec<TreeNode>> {
        let mut out = Vec::new();
        for entry in fs::read_dir(dir)? {
            let entry = entry?;
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.starts_with('.') {
                continue;
            }
            let path = entry.path();
            let ty = entry.file_type()?;
            if ty.is_dir() {
                out.push(TreeNode { name, path: rel_of(root, &path), kind: Kind::Folder, children: walk(root, &path)? });
            } else if ty.is_file() && name.ends_with(EXT) {
                out.push(TreeNode {
                    name: name[..name.len() - EXT.len()].to_string(),
                    path: rel_of(root, &path),
                    kind: Kind::Note,
                    children: Vec::new(),
                });
            }
        }
        out.sort_by(|a, b| {
            (a.kind == Kind::Note, a.name.to_lowercase()).cmp(&(b.kind == Kind::Note, b.name.to_lowercase()))
        });
        Ok(out)
    }
    fs::create_dir_all(root)?;
    walk(root, root)
}

// ---------- 읽기·쓰기 ----------

fn parse_note(bytes: &[u8]) -> Result<NoteFile> {
    let note: NoteFile = serde_json::from_slice(bytes).map_err(|_| StoreError::Corrupt)?;
    if note.version > VERSION {
        return Err(StoreError::NewerVersion(note.version));
    }
    if note.version == 0 || !note.doc.is_object() {
        return Err(StoreError::Corrupt);
    }
    Ok(note)
}

fn note_path(root: &Path, rel: &str) -> Result<PathBuf> {
    if !rel.ends_with(EXT) {
        return Err(StoreError::InvalidPath("메모 파일이 아닙니다"));
    }
    resolve_rel(root, rel)
}

pub fn read_note(root: &Path, rel: &str) -> Result<NoteFile> {
    parse_note(&fs::read(note_path(root, rel)?)?)
}

/// 임시 파일에 쓰고 교체한다. 기존 파일이 깨졌거나 더 새 버전이면 덮어쓰지 않는다.
#[cfg(test)]
pub fn write_note(root: &Path, rel: &str, title: &str, doc: Value) -> Result<()> {
    write_note_from(root, rel, title, doc, None)
}

/// `base`가 있으면, 파일 본문이 `base`도 새 문서도 아닐 때(밖에서 바뀜) 덮어쓰지 않는다.
pub fn write_note_from(root: &Path, rel: &str, title: &str, doc: Value, base: Option<&Value>) -> Result<()> {
    // 새 문서도 읽을 때와 같은 기준을 통과해야 한다(그렇지 않으면 저장은 되는데 다시 열 수 없다).
    if !doc.is_object() {
        return Err(StoreError::InvalidPath("문서 형식이 올바르지 않습니다"));
    }
    let target = note_path(root, rel)?;
    let _g = lock();
    let before = fs::read(&target)?;
    let current = parse_note(&before)?;
    if base.is_some_and(|b| !same_json(b, &current.doc) && !same_json(&current.doc, &doc)) {
        return Err(StoreError::InvalidPath("파일이 밖에서 바뀌어 저장하지 않았습니다. 탭을 닫았다 다시 열면 입력은 따로 보관됩니다"));
    }
    let note = NoteFile { version: VERSION, title: title.to_string(), updated_at: now(), doc };
    let bytes = serde_json::to_vec_pretty(&note).map_err(|e| StoreError::Io(e.to_string()))?;
    let dir = target.parent().ok_or(StoreError::InvalidPath("부모 폴더가 없습니다"))?;
    // 호출마다 새 이름으로 배타 생성한다(긴 파일 이름·동시 저장·링크로 바꿔치기된 임시 파일을 피한다).
    let tmp = dir.join(format!(".w{}-{}.tmp", std::process::id(), SEQ.fetch_add(1, Ordering::Relaxed)));
    let written = (|| -> std::io::Result<()> {
        let mut f = fs::OpenOptions::new().write(true).create_new(true).open(&tmp)?;
        f.write_all(&bytes)?;
        f.sync_all()
    })();
    // shortcut: Windows의 rename은 기존 파일을 교체한다. 같은 볼륨 안이라 원자적이다.
    written
        .and_then(|_| {
            // 임시 파일을 쓰는 사이 밖에서 바뀌었으면 덮지 않는다. 남는 틈은 이 비교와 rename 사이뿐이다.
            if fs::read(&target)? != before {
                return Err(std::io::Error::other("저장하는 사이 파일이 밖에서 바뀌었습니다"));
            }
            fs::rename(&tmp, &target)
        })
        .inspect_err(|_| {
        let _ = fs::remove_file(&tmp);
    })?;
    Ok(())
}

/// JS를 거치면 `1.0`이 `1`이 되므로 숫자는 값으로 비교한다.
fn same_json(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(x), Value::Number(y)) => x == y || (x.is_f64() != y.is_f64() && x.as_f64() == y.as_f64()),
        (Value::Array(x), Value::Array(y)) => x.len() == y.len() && x.iter().zip(y).all(|(x, y)| same_json(x, y)),
        (Value::Object(x), Value::Object(y)) => x.len() == y.len() && x.iter().all(|(k, v)| y.get(k).is_some_and(|w| same_json(v, w))),
        _ => a == b,
    }
}

/// 비정상 종료로 남은 `.<이름>.tmp` 파일을 지운다. 지운 개수를 돌려준다.
pub fn cleanup_tmp(root: &Path) -> Result<usize> {
    fn walk(dir: &Path) -> usize {
        let Ok(rd) = fs::read_dir(dir) else { return 0 };
        let mut n = 0;
        for e in rd.flatten() {
            let p = e.path();
            let name = e.file_name().to_string_lossy().into_owned();
            let Ok(ty) = e.file_type() else { continue };
            if ty.is_dir() {
                n += walk(&p);
            } else if name.starts_with('.') && name.ends_with(".tmp") && fs::remove_file(&p).is_ok() {
                n += 1;
            }
        }
        n
    }
    Ok(walk(root))
}

// ---------- 만들기·이름 바꾸기 ----------

fn unique(dir: &Path, base: &str, suffix: &str) -> PathBuf {
    let first = dir.join(format!("{base}{suffix}"));
    if !first.exists() {
        return first;
    }
    (2..)
        .map(|n| dir.join(format!("{base} ({n}){suffix}")))
        .find(|p| !p.exists())
        .unwrap()
}

#[cfg(test)]
pub fn create_note(root: &Path, parent: &str, name: &str) -> Result<String> {
    create_note_with(root, parent, name, None)
}

/// 메모를 만든다. `doc`가 있으면 그 본문으로 만든다(쓰기에 실패하면 만든 파일을 지운다).
pub fn create_note_with(root: &Path, parent: &str, name: &str, doc: Option<Value>) -> Result<String> {
    if doc.as_ref().is_some_and(|d| !d.is_object()) {
        return Err(StoreError::InvalidPath("문서 형식이 올바르지 않습니다"));
    }
    let name = validate_name(name)?;
    let dir = resolve_rel(root, parent)?;
    let _g = lock();
    if !dir.is_dir() {
        return Err(StoreError::NotFound);
    }
    let note = NoteFile { version: VERSION, title: name.clone(), updated_at: now(), doc: doc.unwrap_or_else(empty_doc) };
    let bytes = serde_json::to_vec_pretty(&note).map_err(|e| StoreError::Io(e.to_string()))?;
    // 숨김 임시 파일에 다 쓴 뒤 게시한다: 반쪽 메모가 보이지 않고, 실패해도 우리가 만든 임시 파일만 지운다.
    let tmp = dir.join(format!(".w{}-{}.tmp", std::process::id(), SEQ.fetch_add(1, Ordering::Relaxed)));
    let mut f = fs::OpenOptions::new().write(true).create_new(true).open(&tmp)?;
    let written = f.write_all(&bytes).and_then(|_| f.sync_all());
    drop(f);
    let published = (|| {
        written?;
        for _ in 0..1000 {
            let path = unique(&dir, &name, EXT);
            match move_new(&tmp, &path) {
                Ok(()) => return Ok(rel_of(root, &path)),
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
                Err(e) => return Err(e.into()),
            }
        }
        Err(StoreError::Io("같은 이름이 너무 많습니다".into()))
    })();
    if published.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    published
}

/// 대상이 이미 있으면 실패하는 이동(`fs::rename`은 덮어쓴다).
fn move_new(from: &Path, to: &Path) -> std::io::Result<()> {
    use std::os::windows::ffi::OsStrExt;
    // API를 직접 부를 때는 긴 경로(260자 초과)용 `\?` 형태가 필요하다. canonicalize가 그 형태를 준다.
    // 상위 폴더만 정규화한다: 파일 자체를 정규화하면 링크를 따라가 저장소 밖 파일을 옮길 수 있다.
    let long = |p: &Path| -> std::io::Result<std::path::PathBuf> {
        match (p.parent(), p.file_name()) {
            (Some(dir), Some(name)) => Ok(fs::canonicalize(dir)?.join(name)),
            _ => Ok(p.to_path_buf()),
        }
    };
    let (from, to) = (long(from)?, long(to)?);
    let wide = |p: &Path| p.as_os_str().encode_wide().chain(std::iter::once(0)).collect::<Vec<u16>>();
    let (from, to) = (wide(&from), wide(&to));
    // SAFETY: 두 버퍼 모두 널로 끝나고 호출 동안 살아 있다. 플래그 0은 덮어쓰기를 허용하지 않는다.
    if unsafe { windows_sys::Win32::Storage::FileSystem::MoveFileExW(from.as_ptr(), to.as_ptr(), 0) } == 0 {
        return Err(std::io::Error::last_os_error());
    }
    Ok(())
}

pub fn create_folder(root: &Path, parent: &str, name: &str) -> Result<String> {
    let name = validate_name(name)?;
    let dir = resolve_rel(root, parent)?;
    let _g = lock();
    if !dir.is_dir() {
        return Err(StoreError::NotFound);
    }
    for _ in 0..1000 {
        let path = unique(&dir, &name, "");
        match fs::create_dir(&path) {
            Ok(()) => return Ok(rel_of(root, &path)),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e.into()),
        }
    }
    Err(StoreError::Io("같은 이름이 너무 많습니다".into()))
}

pub fn rename_entry(root: &Path, rel: &str, new_name: &str) -> Result<String> {
    let new_name = validate_name(new_name)?;
    let from = resolve_rel(root, rel)?;
    if from == root {
        return Err(StoreError::InvalidPath("저장 폴더 자체는 바꿀 수 없습니다"));
    }
    let _g = lock();
    let is_note = from.is_file();
    if !from.exists() {
        return Err(StoreError::NotFound);
    }
    let suffix = if is_note { EXT } else { "" };
    let to = from.parent().unwrap().join(format!("{new_name}{suffix}"));
    if to == from {
        return Ok(rel.to_string());
    }
    // Windows는 대소문자를 구분하지 않아 a→A 의 목적지가 "이미 있는" 자기 자신으로 보인다.
    let lower = |p: &Path| p.file_name().map(|n| n.to_string_lossy().to_lowercase());
    let case_only = cfg!(windows) && from.parent() == to.parent() && lower(&from) == lower(&to);
    if to.exists() && !case_only {
        return Err(StoreError::InvalidName("같은 이름이 이미 있습니다"));
    }
    fs::rename(&from, &to)?;
    Ok(rel_of(root, &to))
}

// ---------- 휴지통 ----------

static SEQ: AtomicU64 = AtomicU64::new(0);

/// 휴지통 폴더. 링크(junction 등)로 바깥을 가리키면 쓰지 않는다.
fn trash_dir(root: &Path) -> Result<PathBuf> {
    let dir = root.join(TRASH);
    fs::create_dir_all(&dir)?;
    if dir.canonicalize()? != root.canonicalize()?.join(TRASH) {
        return Err(StoreError::InvalidPath("휴지통 위치가 올바르지 않습니다"));
    }
    Ok(dir)
}

pub fn trash_entry(root: &Path, rel: &str) -> Result<()> {
    let from = resolve_rel(root, rel)?;
    if from == root {
        return Err(StoreError::InvalidPath("저장 폴더 자체는 지울 수 없습니다"));
    }
    let _g = lock();
    if !from.exists() {
        return Err(StoreError::NotFound);
    }
    let id = format!("{}-{}", chrono::Utc::now().timestamp_millis(), SEQ.fetch_add(1, Ordering::Relaxed));
    let slot = trash_dir(root)?.join(&id);
    fs::create_dir(&slot)?; // 이미 있으면 실패한다. 남의 슬롯을 지우지 않도록 여기서 먼저 끝낸다.
    let name = from.file_name().unwrap().to_string_lossy().into_owned();
    let meta = TrashItem { id: id.clone(), name, original: rel.to_string(), deleted_at: now() };
    // meta를 먼저 쓴다: 중간에 멈춰도 메모는 제자리에 있고, 짝 없는 meta는 list_trash가 치운다.
    let done = serde_json::to_vec(&meta)
        .map_err(|e| StoreError::Io(e.to_string()))
        .and_then(|b| fs::write(slot.join("meta.json"), b).map_err(StoreError::from))
        .and_then(|_| fs::rename(&from, slot.join("item")).map_err(StoreError::from));
    if done.is_err() {
        let _ = fs::remove_dir_all(&slot); // 우리가 방금 만든 슬롯이다(item은 옮겨지지 않았다).
    }
    done
}

pub fn list_trash(root: &Path) -> Result<Vec<TrashItem>> {
    let mut out = Vec::new();
    let _g = lock();
    if !root.join(TRASH).exists() {
        return Ok(out);
    }
    let dir = trash_dir(root)?;
    let Ok(rd) = fs::read_dir(&dir) else { return Ok(out) };
    for e in rd.flatten() {
        let slot = e.path();
        let Ok(bytes) = fs::read(slot.join("meta.json")) else { continue };
        let Ok(item) = serde_json::from_slice::<TrashItem>(&bytes) else { continue };
        if slot.join("item").symlink_metadata().is_ok() {
            out.push(item);
        } else {
            // 옮기기 전에 멈춘 흔적: meta만 있는 슬롯이다.
            let _ = fs::remove_file(slot.join("meta.json"));
            let _ = fs::remove_dir(&slot);
        }
    }
    out.sort_by(|a, b| b.deleted_at.cmp(&a.deleted_at));
    Ok(out)
}

/// 우리가 만든 슬롯 이름: `밀리초-번호`.
fn is_slot_id(id: &str) -> bool {
    id.split_once('-')
        .is_some_and(|(a, b)| [a, b].iter().all(|p| !p.is_empty() && p.bytes().all(|c| c.is_ascii_digit())))
}

pub fn restore_trash(root: &Path, id: &str) -> Result<String> {
    if !is_slot_id(id) {
        return Err(StoreError::InvalidName("올바르지 않은 휴지통 항목입니다"));
    }
    let _g = lock();
    let slot = trash_dir(root)?.join(id);
    let meta: TrashItem =
        serde_json::from_slice(&fs::read(slot.join("meta.json"))?).map_err(|_| StoreError::Corrupt)?;
    let original = resolve_rel(root, &meta.original)?;
    let parent = original.parent().ok_or(StoreError::InvalidPath("부모 폴더가 없습니다"))?;
    // 이름은 검증을 통과한 원래 경로의 마지막 성분에서 가져온다(meta.name은 믿지 않는다).
    let name = original.file_name().ok_or(StoreError::Corrupt)?.to_string_lossy().into_owned();
    fs::create_dir_all(parent)?;
    let (base, suffix) = match name.strip_suffix(EXT) {
        Some(b) => (b.to_string(), EXT),
        None => (name.clone(), ""),
    };
    let to = unique(parent, &base, suffix);
    fs::rename(slot.join("item"), &to)?;
    let _ = fs::remove_dir_all(&slot);
    Ok(rel_of(root, &to))
}

/// 휴지통의 한 항목을 영구 삭제한다. 휴지통 슬롯(`밀리초-번호`)만 대상이며, 메모 폴더의 파일은 건드리지 않는다.
pub fn purge_trash(root: &Path, id: &str) -> Result<()> {
    if !is_slot_id(id) {
        return Err(StoreError::InvalidName("올바르지 않은 휴지통 항목입니다"));
    }
    let _g = lock();
    let slot = trash_dir(root)?.join(id);
    if slot.symlink_metadata().is_err() {
        return Err(StoreError::NotFound);
    }
    fs::remove_dir_all(&slot)?; // 링크는 따라가지 않고 링크 자체만 지운다
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_integer_written_as_a_float_is_the_same_content() {
        let d = tempfile::tempdir().unwrap();
        let p = create_note(d.path(), "", "a").unwrap();
        write_note(d.path(), &p, "a", serde_json::json!({"type":"doc","level":1.0})).unwrap();
        let from_js = serde_json::json!({"type":"doc","level":1});
        write_note_from(d.path(), &p, "a", serde_json::json!({"type":"doc","level":2}), Some(&from_js)).unwrap();
    }

    #[test]
    fn big_integers_that_round_to_the_same_float_are_different() {
        let v = |s: &str| serde_json::from_str::<Value>(s).unwrap();
        assert!(!same_json(&v("9007199254740992"), &v("9007199254740993")));
        assert!(same_json(&v("1"), &v("1.0")));
    }

    #[test]
    fn a_long_title_in_a_deep_folder_can_still_be_created() {
        let d = tempfile::tempdir().unwrap();
        let folder = create_folder(d.path(), "", &"깊".repeat(100)).unwrap();
        let p = create_note(d.path(), &folder, &"가".repeat(190)).unwrap(); // 전체 경로가 260자를 넘는다
        read_note(d.path(), &p).unwrap();
    }

    #[test]
    fn publishing_never_replaces_an_existing_file() {
        let d = tempfile::tempdir().unwrap();
        let (a, b) = (d.path().join("a"), d.path().join("b"));
        fs::write(&a, "새").unwrap();
        fs::write(&b, "원래").unwrap();
        assert_eq!(move_new(&a, &b).unwrap_err().kind(), std::io::ErrorKind::AlreadyExists);
        assert_eq!(fs::read_to_string(&b).unwrap(), "원래");
    }

    #[test]
    fn a_note_can_be_created_with_its_content_in_one_step() {
        let d = tempfile::tempdir().unwrap();
        let doc = serde_json::json!({"type":"doc","content":[]});
        let p = create_note_with(d.path(), "", "a", Some(doc.clone())).unwrap();
        assert_eq!(read_note(d.path(), &p).unwrap().doc, doc);
        assert!(create_note_with(d.path(), "", "b", Some(serde_json::json!(1))).is_err());
        assert_eq!(fs::read_dir(d.path()).unwrap().count(), 1);
    }

    #[test]
    fn a_save_does_not_overwrite_content_changed_by_someone_else() {
        let d = tempfile::tempdir().unwrap();
        let p = create_note(d.path(), "", "a").unwrap();
        let doc = |t: &str| serde_json::json!({"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":t}]}]});
        write_note(d.path(), &p, "a", doc("처음")).unwrap();
        write_note_from(d.path(), &p, "a", doc("둘째"), Some(&doc("처음"))).unwrap();
        assert!(write_note_from(d.path(), &p, "a", doc("셋째"), Some(&doc("처음"))).is_err());
        assert_eq!(read_note(d.path(), &p).unwrap().doc, doc("둘째"));
        write_note_from(d.path(), &p, "a", doc("둘째"), Some(&doc("처음"))).expect("이미 같은 내용이면 허용");
    }
    use tempfile::TempDir;

    fn root() -> TempDir {
        tempfile::tempdir().unwrap()
    }

    #[test]
    fn create_note_twice_never_overwrites() {
        let d = root();
        let a = create_note(d.path(), "", "회의록").unwrap();
        write_note(d.path(), &a, "회의록", json!({"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"원본"}]}]})).unwrap();
        let b = create_note(d.path(), "", "회의록").unwrap();
        assert_eq!(a, "회의록.note.json");
        assert_eq!(b, "회의록 (2).note.json");
        assert!(read_note(d.path(), &a).unwrap().doc.to_string().contains("원본"));
    }

    #[test]
    fn write_then_read_round_trips() {
        let d = root();
        let p = create_note(d.path(), "", "a").unwrap();
        let doc = json!({"type":"doc","content":[{"type":"heading","attrs":{"level":2}}]});
        write_note(d.path(), &p, "제목", doc.clone()).unwrap();
        let n = read_note(d.path(), &p).unwrap();
        assert_eq!((n.version, n.title.as_str(), n.doc), (1, "제목", doc));
    }

    #[test]
    fn leftover_tmp_keeps_original_and_is_cleaned() {
        let d = root();
        let p = create_note(d.path(), "", "a").unwrap();
        fs::write(d.path().join(".a.note.json.tmp"), b"{\"half").unwrap();
        assert!(read_note(d.path(), &p).is_ok());
        assert_eq!(cleanup_tmp(d.path()).unwrap(), 1);
        assert!(!d.path().join(".a.note.json.tmp").exists());
    }

    #[test]
    fn corrupt_or_newer_files_are_refused_and_never_overwritten() {
        let d = root();
        for (name, body) in [("empty", ""), ("broken", "{"), ("newer", r#"{"version":2,"title":"x","updatedAt":"t","doc":{}}"#), ("nodoc", r#"{"version":1,"title":"x","updatedAt":"t","doc":5}"#)] {
            let file = d.path().join(format!("{name}{EXT}"));
            fs::write(&file, body).unwrap();
            let rel = format!("{name}{EXT}");
            assert!(read_note(d.path(), &rel).is_err(), "{name}");
            assert!(write_note(d.path(), &rel, "t", empty_doc()).is_err(), "{name} 쓰기");
            assert_eq!(fs::read_to_string(&file).unwrap(), body, "{name} 내용 불변");
        }
        assert_eq!(read_note(d.path(), "newer.note.json"), Err(StoreError::NewerVersion(2)));
        assert_eq!(read_note(d.path(), "empty.note.json"), Err(StoreError::Corrupt));
    }

    #[test]
    fn trash_hides_then_restores_with_suffix_on_conflict() {
        let d = root();
        create_folder(d.path(), "", "개인").unwrap();
        let p = create_note(d.path(), "개인", "메모").unwrap();
        trash_entry(d.path(), &p).unwrap();
        assert!(list_tree(d.path()).unwrap()[0].children.is_empty());
        let items = list_trash(d.path()).unwrap();
        assert_eq!((items.len(), items[0].original.as_str()), (1, "개인/메모.note.json"));
        create_note(d.path(), "개인", "메모").unwrap(); // 원래 자리가 이미 찼다
        let back = restore_trash(d.path(), &items[0].id).unwrap();
        assert_eq!(back, "개인/메모 (2).note.json");
        assert!(list_trash(d.path()).unwrap().is_empty());
    }

    #[test]
    fn list_tree_hides_dot_entries_and_sorts_folders_first() {
        let d = root();
        create_note(d.path(), "", "나").unwrap();
        create_note(d.path(), "", "가").unwrap();
        create_folder(d.path(), "", "하").unwrap();
        create_folder(d.path(), "", "다").unwrap();
        fs::create_dir(d.path().join(".trash")).unwrap();
        fs::write(d.path().join(".hidden.note.json"), "{}").unwrap();
        fs::write(d.path().join("readme.txt"), "x").unwrap();
        let names: Vec<_> = list_tree(d.path()).unwrap().into_iter().map(|n| n.name).collect();
        assert_eq!(names, ["다", "하", "가", "나"]);
    }

    #[test]
    fn rename_refuses_existing_name_and_keeps_kind_suffix() {
        let d = root();
        let a = create_note(d.path(), "", "a").unwrap();
        create_note(d.path(), "", "b").unwrap();
        assert!(rename_entry(d.path(), &a, "b").is_err());
        assert_eq!(rename_entry(d.path(), &a, "c").unwrap(), "c.note.json");
        let f = create_folder(d.path(), "", "폴").unwrap();
        assert_eq!(rename_entry(d.path(), &f, "새폴").unwrap(), "새폴");
    }

    #[test]
    fn ipc_paths_outside_root_are_rejected() {
        let d = root();
        assert!(read_note(d.path(), "../x.note.json").is_err());
        assert!(trash_entry(d.path(), ".trash").is_err());
        assert!(create_note(d.path(), "..", "x").is_err());
        assert!(rename_entry(d.path(), "", "x").is_err());
        assert!(restore_trash(d.path(), "../etc").is_err());
    }

    #[test]
    fn write_refuses_a_non_object_doc_and_keeps_the_file() {
        let d = root();
        let p = create_note(d.path(), "", "a").unwrap();
        let before = fs::read(d.path().join("a.note.json")).unwrap();
        for bad in [json!(null), json!(5), json!([1]), json!("x")] {
            assert!(write_note(d.path(), &p, "t", bad).is_err());
        }
        assert_eq!(fs::read(d.path().join("a.note.json")).unwrap(), before);
        assert!(read_note(d.path(), &p).is_ok());
    }

    #[test]
    fn concurrent_writes_to_one_note_never_corrupt_it() {
        let d = root();
        let p = create_note(d.path(), "", "a").unwrap();
        let long = json!({"type":"doc","content":[{"type":"text","text":"가".repeat(20000)}]});
        let short = json!({"type":"doc"});
        std::thread::scope(|s| {
            for i in 0..8 {
                let (root, p, long, short) = (d.path(), &p, &long, &short);
                s.spawn(move || {
                    for j in 0..25 {
                        let doc = if (i + j) % 2 == 0 { long.clone() } else { short.clone() };
                        write_note(root, p, "t", doc).unwrap();
                    }
                });
            }
        });
        assert!(read_note(d.path(), &p).is_ok(), "동시 저장 뒤에도 읽혀야 한다");
        assert_eq!(cleanup_tmp(d.path()).unwrap(), 0, "임시 파일이 남지 않는다");
    }

    #[test]
    fn write_works_for_a_255_unit_file_name() {
        let d = root();
        let name = format!("{}{EXT}", "가".repeat(245));
        let note = NoteFile { version: 1, title: "t".into(), updated_at: "t".into(), doc: empty_doc() };
        fs::write(d.path().join(&name), serde_json::to_vec(&note).unwrap()).unwrap();
        write_note(d.path(), &name, "새 제목", empty_doc()).unwrap();
        assert_eq!(read_note(d.path(), &name).unwrap().title, "새 제목");
    }

    #[test]
    fn restore_takes_the_name_from_original_not_from_tampered_meta() {
        let d = root();
        let p = create_note(d.path(), "", "메모").unwrap();
        trash_entry(d.path(), &p).unwrap();
        let id = list_trash(d.path()).unwrap()[0].id.clone();
        let meta = d.path().join(".trash").join(&id).join("meta.json");
        let mut m: Value = serde_json::from_slice(&fs::read(&meta).unwrap()).unwrap();
        m["name"] = json!("../../evil.note.json");
        fs::write(&meta, serde_json::to_vec(&m).unwrap()).unwrap();
        let back = restore_trash(d.path(), &id).unwrap();
        assert_eq!(back, "메모.note.json");
        assert!(!d.path().parent().unwrap().join("evil.note.json").exists());
    }

    #[test]
    fn restore_rejects_slot_ids_that_are_not_ours() {
        let d = root();
        for bad in ["abc", "1-", "-1", "1-2-3", "1 -2", "..", "1-a"] {
            assert!(restore_trash(d.path(), bad).is_err(), "{bad:?}");
        }
    }

    #[test]
    fn list_trash_drops_slots_that_lost_their_item() {
        let d = root();
        let p = create_note(d.path(), "", "메모").unwrap();
        trash_entry(d.path(), &p).unwrap();
        let id = list_trash(d.path()).unwrap()[0].id.clone();
        fs::remove_file(d.path().join(".trash").join(&id).join("item")).unwrap(); // meta만 남은 중단 상태
        assert!(list_trash(d.path()).unwrap().is_empty());
        assert!(!d.path().join(".trash").join(&id).exists(), "빈 슬롯은 치운다");
    }

    #[cfg(windows)]
    #[test]
    fn case_only_rename_is_allowed_on_windows() {
        let d = root();
        let a = create_note(d.path(), "", "a").unwrap();
        assert_eq!(rename_entry(d.path(), &a, "A").unwrap(), "A.note.json");
        let names: Vec<_> = list_tree(d.path()).unwrap().into_iter().map(|n| n.name).collect();
        assert_eq!(names, ["A"]);
    }

    #[cfg(windows)]
    #[test]
    fn trash_refuses_a_trash_folder_that_is_a_junction() {
        let outside = tempfile::tempdir().unwrap();
        let d = root();
        let p = create_note(d.path(), "", "메모").unwrap();
        let ok = std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(d.path().join(".trash"))
            .arg(outside.path())
            .output()
            .unwrap()
            .status
            .success();
        assert!(ok);
        assert!(trash_entry(d.path(), &p).is_err());
        assert!(d.path().join("메모.note.json").exists(), "메모는 그대로");
        assert_eq!(fs::read_dir(outside.path()).unwrap().count(), 0, "밖에는 아무것도 쓰지 않는다");
    }

    #[test]
    fn purge_removes_only_the_trash_slot() {
        let d = root();
        let keep = create_note(d.path(), "", "남김").unwrap();
        let gone = create_note(d.path(), "", "버림").unwrap();
        trash_entry(d.path(), &gone).unwrap();
        let id = list_trash(d.path()).unwrap()[0].id.clone();
        purge_trash(d.path(), &id).unwrap();
        assert!(list_trash(d.path()).unwrap().is_empty());
        assert!(!d.path().join(".trash").join(&id).exists());
        assert!(read_note(d.path(), &keep).is_ok());
    }

    #[test]
    fn purge_rejects_ids_that_are_not_ours_and_missing_slots() {
        let d = root();
        let n = create_note(d.path(), "", "메모").unwrap();
        for bad in ["..", "../메모.note.json", "", "1-", "-1", "a-b", "1-2-3"] {
            assert!(matches!(purge_trash(d.path(), bad), Err(StoreError::InvalidName(_))), "{bad}");
        }
        assert_eq!(purge_trash(d.path(), "1-1"), Err(StoreError::NotFound));
        assert!(read_note(d.path(), &n).is_ok());
    }
}
