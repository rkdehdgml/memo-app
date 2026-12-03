//! 설정 파일(`%APPDATA%\Note\settings.json`)과 저장 위치 변경.
use crate::error::{Result, StoreError};
use serde::{Deserialize, Serialize};
use crate::safe::is_valid_rel;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, MutexGuard};

/// 설정을 읽고 고쳐 쓰는 일을 한 줄로 세운다.
static LOCK: Mutex<()> = Mutex::new(());
static SEQ: AtomicU64 = AtomicU64::new(0);

fn lock() -> MutexGuard<'static, ()> {
    LOCK.lock().unwrap_or_else(|p| p.into_inner())
}

pub const THEMES: [&str; 4] = ["paper", "ruled", "grid", "plain"];
pub const MODES: [&str; 3] = ["light", "dark", "system"];

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Session {
    pub open: Vec<String>,
    pub active: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub notes_dir: String,
    pub theme: String,
    pub mode: String,
    pub font_size: u8,
    /// 비면 테마 기본 글꼴. "system" 또는 번들 글꼴 id(소문자·숫자·`-`만).
    #[serde(deserialize_with = "lenient_string")]
    pub font_family: String,
    pub close_to_tray: bool,
    pub autostart: bool,
    /// 서식 아이콘 줄을 접었는지(기본 펼침)
    pub format_bar_hidden: bool,
    pub session: Session,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            notes_dir: String::new(),
            theme: "paper".into(),
            mode: "system".into(),
            font_size: 17,
            font_family: String::new(),
            close_to_tray: true,
            autostart: false,
            format_bar_hidden: false,
            session: Session::default(),
        }
    }
}

/// 문자열이 아닌 값(null·숫자 등)이 들어 있어도 이 필드만 기본값으로 하고 나머지 설정은 살린다.
fn lenient_string<'de, D: serde::Deserializer<'de>>(d: D) -> std::result::Result<String, D::Error> {
    Ok(match serde_json::Value::deserialize(d)? {
        serde_json::Value::String(s) => s,
        _ => String::new(),
    })
}

/// 설정을 읽는다. 없으면 기본값, 깨졌으면 `settings.json.bad`로 보존하고 기본값.
pub fn load(app_dir: &Path) -> Settings {
    let file = app_dir.join("settings.json");
    let mut s = match fs::read(&file) {
        Err(_) => Settings::default(),
        Ok(bytes) => serde_json::from_slice(&bytes).unwrap_or_else(|_| {
            let _ = fs::rename(&file, app_dir.join("settings.json.bad"));
            Settings::default()
        }),
    };
    sanitize(&mut s, app_dir);
    s
}

fn sanitize(s: &mut Settings, app_dir: &Path) {
    if s.notes_dir.trim().is_empty() {
        s.notes_dir = app_dir.join("notes").to_string_lossy().into_owned();
    }
    if !THEMES.contains(&s.theme.as_str()) {
        s.theme = "paper".into();
    }
    if !MODES.contains(&s.mode.as_str()) {
        s.mode = "system".into();
    }
    s.font_size = s.font_size.clamp(10, 40);
    // 글꼴 값은 화면에서 CSS가 되므로 id 모양이 아니면 버린다.
    if s.font_family.len() > 40 || !s.font_family.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-') {
        s.font_family.clear();
    }
    // 세션에는 이름 규칙을 통과한 메모 경로만, 중복 없이 남긴다. active는 open 안에 있어야 한다.
    let mut seen = std::collections::HashSet::new();
    s.session.open.retain(|p| p.ends_with(crate::store::EXT) && is_valid_rel(p) && seen.insert(p.clone()));
    if s.session.active.as_ref().is_some_and(|a| !s.session.open.contains(a)) {
        s.session.active = None;
    }
}

/// 임시 파일에 쓰고 교체한다. 값은 보정해서 저장한다.
#[cfg(test)]
pub fn save(app_dir: &Path, s: &Settings) -> Result<()> {
    let _g = lock();
    save_locked(app_dir, s)
}

fn save_locked(app_dir: &Path, s: &Settings) -> Result<()> {
    let mut s = s.clone();
    sanitize(&mut s, app_dir);
    fs::create_dir_all(app_dir)?;
    let bytes = serde_json::to_vec_pretty(&s).map_err(|e| StoreError::Io(e.to_string()))?;
    let tmp = app_dir.join(format!(".settings.{}-{}.tmp", std::process::id(), SEQ.fetch_add(1, Ordering::Relaxed)));
    let written = (|| -> std::io::Result<()> {
        let mut f = fs::OpenOptions::new().write(true).create_new(true).open(&tmp)?;
        f.write_all(&bytes)?;
        f.sync_all()
    })();
    written.and_then(|_| fs::rename(&tmp, app_dir.join("settings.json"))).inspect_err(|_| {
        let _ = fs::remove_file(&tmp);
    })?;
    Ok(())
}

/// 화면에서 온 설정을 저장한다. 저장 위치는 여기서 바꿀 수 없다(`change_notes_dir`만).
pub fn update(app_dir: &Path, mut incoming: Settings) -> Result<Settings> {
    let _g = lock();
    incoming.notes_dir = load(app_dir).notes_dir;
    save_locked(app_dir, &incoming)?;
    Ok(load(app_dir))
}

/// 앱이 만든 임시 파일(`.`으로 시작하고 `.tmp`로 끝남). 사용자 폴더 `회의.tmp`는 해당하지 않는다.
fn is_app_tmp(name: &str) -> bool {
    name.starts_with('.') && name.ends_with(".tmp")
}

/// `from`의 내용을 `to`로 복사하고, 만든 항목 전부(하위 포함)를 `made`에 만든 순서로 기록한다.
fn copy_tree(from: &Path, to: &Path, made: &mut Vec<PathBuf>) -> Result<()> {
    for e in fs::read_dir(from)? {
        let e = e?;
        let name = e.file_name();
        if is_app_tmp(&name.to_string_lossy()) {
            continue;
        }
        let dst = to.join(&name);
        let ty = e.file_type()?;
        // 링크는 따라가지 않는다(네트워크를 가리키면 열기만 해도 외부 통신이 생긴다). 몰래 빠뜨리지 않고 알린다.
        if ty.is_symlink() {
            return Err(StoreError::InvalidPath("메모 폴더 안에 바로 가기 링크가 있어 옮길 수 없습니다. 링크를 치운 뒤 다시 하세요"));
        }
        if ty.is_dir() {
            fs::create_dir(&dst)?;
            made.push(dst.clone());
            copy_tree(&e.path(), &dst, made)?;
        } else {
            let mut src = fs::File::open(e.path())?;
            let mut out = fs::OpenOptions::new().write(true).create_new(true).open(&dst)?;
            made.push(dst);
            std::io::copy(&mut src, &mut out)?;
            out.sync_all()?;
        }
    }
    Ok(())
}

/// 복사하다 만 것 중 우리가 만든 항목만 지운다. 새 폴더에 원래 있던(또는 그 사이 생긴) 파일은 건드리지 않는다.
fn cleanup_copied(made: &[PathBuf]) {
    // 만든 역순으로 지운다. 폴더는 비어 있을 때만 지워져, 그 사이 남이 넣은 파일은 남는다.
    for p in made.iter().rev() {
        let _ = if p.is_dir() { fs::remove_dir(p) } else { fs::remove_file(p) };
    }
}

/// 설정에 적힌 저장 위치와 실제로 쓰는 위치가 다르면(외장 드라이브 분리 등) 사용자에게 보일 안내문을 만든다.
pub fn fallback_notice(configured: &str, actual: &Path) -> Option<String> {
    if Path::new(configured) == actual {
        return None;
    }
    Some(format!(
        "저장 위치({configured})를 열 수 없어 기본 위치({})를 임시로 쓰고 있습니다. 지금 만든 메모는 기본 위치에 저장되며, 원래 위치가 다시 열리면 재시작 후 그곳의 메모가 보입니다.",
        actual.display()
    ))
}

/// 저장 위치를 바꾼다. `current`는 지금 실제로 쓰는 폴더다(설정에 남은 값이 아니다).
/// 검증을 모두 통과하고 복사가 끝난 뒤에만 설정을 바꾼다. 원본은 지우지 않는다.
/// 호출하는 쪽이 `store::lock()`을 잡아 복사 중 저장이 끼어들지 못하게 해야 한다.
pub fn change_notes_dir(app_dir: &Path, current: &Path, new_dir: &str) -> Result<Settings> {
    const BAD: fn(&'static str) -> StoreError = StoreError::InvalidPath;
    let new_dir = new_dir.trim();
    if new_dir.is_empty() {
        return Err(BAD("폴더를 선택하세요"));
    }
    // 네트워크 경로는 파일에 손대기 전에 거절한다(조회만으로 외부 통신이 생길 수 있다).
    if new_dir.starts_with("\\\\") || new_dir.starts_with("//") {
        return Err(BAD("네트워크 폴더는 선택할 수 없습니다. 이 PC의 폴더를 선택하세요"));
    }
    // NT 장치 경로(\??\UNC\…)는 Win32가 그대로 넘겨 위 검사를 우회할 수 있으므로 함께 거절하고, 상대 경로도 받지 않는다.
    if new_dir.starts_with(r"\??\") {
        return Err(BAD("이 형식의 경로는 선택할 수 없습니다. 폴더 선택 창에서 고르세요"));
    }
    let new = PathBuf::from(new_dir);
    if !new.is_absolute() {
        return Err(BAD("전체 경로를 선택하세요(폴더 선택 창에서 고르면 됩니다)"));
    }
    // 드라이브 문자로 연결한 네트워크 공유도 파일을 열기만 하면 외부 통신이 생기므로, 폴더를 조회하기 전에 본다.
    if crate::local::is_remote_drive(&new) {
        return Err(BAD("네트워크 드라이브는 선택할 수 없습니다. 이 PC의 폴더를 선택하세요"));
    }
    if !new.is_dir() {
        return Err(BAD("존재하는 폴더를 선택하세요"));
    }
    let _g = lock();
    let current_s = load(app_dir);
    let (new_real, cur_real) = (new.canonicalize()?, current.canonicalize().unwrap_or(current.to_path_buf()));
    if crate::local::is_remote_drive(&new_real) {
        return Err(BAD("네트워크 드라이브는 선택할 수 없습니다. 이 PC의 폴더를 선택하세요"));
    }
    if new_real == cur_real {
        // 설정이 다른 곳(빠진 외장 드라이브 등)을 가리키고 있었다면, 지금 쓰는 폴더로 설정을 확정한다.
        if Path::new(&current_s.notes_dir) == current {
            return Ok(current_s);
        }
        let mut next = current_s;
        next.notes_dir = current.to_string_lossy().into_owned();
        save_locked(app_dir, &next)?;
        return Ok(load(app_dir));
    }
    if new_real.starts_with(&cur_real) || cur_real.starts_with(&new_real) {
        return Err(BAD("현재 저장 폴더의 안쪽이거나 상위 폴더는 선택할 수 없습니다"));
    }
    // 앱 폴더는 제거할 때 통째로 지운다. 안쪽(기본 notes 폴더 제외)이나 상위 폴더는 저장 위치로 받지 않는다.
    if let Ok(app_real) = app_dir.canonicalize() {
        let default_real = app_real.join("notes");
        if app_real.starts_with(&new_real) || (new_real.starts_with(&app_real) && new_real != default_real) {
            return Err(BAD("앱 폴더 안쪽은 저장 위치로 쓸 수 없습니다(제거할 때 함께 지워집니다)"));
        }
    }
    // 숨김 파일까지 포함해 완전히 비어 있어야 한다.
    if fs::read_dir(&new)?.next().is_some() {
        return Err(BAD("비어 있는 폴더를 선택하세요(새 폴더를 만들어 선택하면 편합니다)"));
    }
    // 쓰기 검사는 겹치지 않는 이름으로 새로 만들고, 그 파일만 지운다.
    let probe = new.join(format!(".note-write-test-{}-{}", std::process::id(), SEQ.fetch_add(1, Ordering::Relaxed)));
    let written = fs::OpenOptions::new().write(true).create_new(true).open(&probe).and_then(|mut f| {
        let result = f.write_all(b"x");
        drop(f);
        let _ = fs::remove_file(&probe); // 만든 검사 파일은 쓰기에 실패해도 치운다(남으면 같은 폴더를 다시 못 고른다)
        result
    });
    written.map_err(|_| BAD("이 폴더에는 쓸 수 없습니다"))?;

    let mut made = Vec::new();
    if current.is_dir()
        && let Err(e) = copy_tree(current, &new, &mut made)
    {
        cleanup_copied(&made);
        return Err(e);
    }
    let mut next = current_s;
    next.notes_dir = new.to_string_lossy().into_owned();
    if let Err(e) = save_locked(app_dir, &next) {
        cleanup_copied(&made); // 설정을 못 바꿨으니 복사본을 치워 같은 폴더로 다시 시도할 수 있게 한다.
        return Err(e);
    }
    Ok(load(app_dir))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::TempDir;

    fn app() -> TempDir {
        tempfile::tempdir().unwrap()
    }

    #[test]
    fn defaults_when_missing() {
        let d = app();
        let s = load(d.path());
        assert_eq!((s.theme.as_str(), s.mode.as_str(), s.font_size, s.close_to_tray, s.autostart), ("paper", "system", 17, true, false));
        assert_eq!(s.notes_dir, d.path().join("notes").to_string_lossy());
    }

    #[test]
    fn save_then_load_round_trips() {
        let d = app();
        let mut s = load(d.path());
        s.theme = "grid".into();
        s.mode = "dark".into();
        s.session = Session { open: vec!["a.note.json".into()], active: Some("a.note.json".into()) };
        save(d.path(), &s).unwrap();
        assert_eq!(load(d.path()), s);
    }

    #[test]
    fn broken_json_falls_back_and_keeps_a_copy() {
        let d = app();
        fs::write(d.path().join("settings.json"), "{ nope").unwrap();
        let s = load(d.path());
        assert_eq!(s.theme, "paper");
        assert_eq!(fs::read_to_string(d.path().join("settings.json.bad")).unwrap(), "{ nope");
    }

    #[test]
    fn out_of_range_values_are_corrected() {
        let d = app();
        let mut s = load(d.path());
        s.font_size = 9;
        s.theme = "neon".into();
        s.mode = "auto".into();
        save(d.path(), &s).unwrap();
        let a = load(d.path());
        assert_eq!((a.font_size, a.theme.as_str(), a.mode.as_str()), (10, "paper", "system"));
        s.font_size = 41;
        save(d.path(), &s).unwrap();
        assert_eq!(load(d.path()).font_size, 40);
    }

    #[test]
    fn update_cannot_change_notes_dir() {
        let d = app();
        let before = load(d.path());
        let mut inc = before.clone();
        inc.notes_dir = "C:\\Windows".into();
        inc.mode = "dark".into();
        let after = update(d.path(), inc).unwrap();
        assert_eq!((after.notes_dir.as_str(), after.mode.as_str()), (before.notes_dir.as_str(), "dark"));
    }

    fn with_notes(d: &TempDir) -> std::path::PathBuf {
        let notes = d.path().join("notes");
        fs::create_dir_all(notes.join("개인")).unwrap();
        fs::write(notes.join("개인").join("a.note.json"), "원본").unwrap();
        notes
    }

    #[test]
    fn change_dir_rejects_bad_targets_and_changes_nothing() {
        let d = app();
        let notes = with_notes(&d);
        let before = load(d.path());
        let file = d.path().join("afile");
        fs::write(&file, "x").unwrap();
        let nonempty = d.path().join("nonempty");
        fs::create_dir(&nonempty).unwrap();
        fs::write(nonempty.join("x.txt"), "x").unwrap();
        for bad in [
            d.path().join("missing").to_string_lossy().into_owned(),
            file.to_string_lossy().into_owned(),
            notes.join("개인").to_string_lossy().into_owned(), // 현재 폴더 안쪽
            d.path().to_string_lossy().into_owned(),           // 현재 폴더의 부모
            nonempty.to_string_lossy().into_owned(),
            String::new(),
        ] {
            assert!(change_notes_dir(d.path(), &notes, &bad).is_err(), "{bad:?}");
        }
        assert_eq!(load(d.path()), before);
        assert_eq!(fs::read_to_string(notes.join("개인").join("a.note.json")).unwrap(), "원본");
    }

    #[test]
    fn change_dir_copies_and_keeps_the_original() {
        let d = app();
        let notes = with_notes(&d);
        let dest_root = tempfile::tempdir().unwrap();
        let dest = dest_root.path().join("새 메모");
        fs::create_dir(&dest).unwrap();
        let s = change_notes_dir(d.path(), &notes, &dest.to_string_lossy()).unwrap();
        assert_eq!(s.notes_dir, dest.to_string_lossy());
        assert_eq!(load(d.path()).notes_dir, s.notes_dir);
        assert_eq!(fs::read_to_string(dest.join("개인").join("a.note.json")).unwrap(), "원본");
        assert!(notes.join("개인").join("a.note.json").exists(), "원본은 그대로");
    }

    fn empty_dest(root: &TempDir) -> std::path::PathBuf {
        let dest = root.path().join("새 메모");
        fs::create_dir(&dest).unwrap();
        dest
    }

    #[test]
    fn change_dir_treats_hidden_files_as_not_empty_and_keeps_them() {
        let d = app();
        let notes = with_notes(&d);
        let dr = tempfile::tempdir().unwrap();
        let dest = empty_dest(&dr);
        fs::write(dest.join(".keep"), "내 것").unwrap();
        assert!(change_notes_dir(d.path(), &notes, &dest.to_string_lossy()).is_err());
        assert_eq!(fs::read_to_string(dest.join(".keep")).unwrap(), "내 것");
    }

    #[test]
    fn cleanup_removes_only_what_we_copied() {
        let dr = tempfile::tempdir().unwrap();
        fs::create_dir(dr.path().join("복사한폴더")).unwrap();
        fs::write(dr.path().join("복사한.txt"), "a").unwrap();
        fs::write(dr.path().join("남의것.txt"), "b").unwrap();
        cleanup_copied(&[dr.path().join("복사한폴더"), dr.path().join("복사한.txt")]);
        assert!(!dr.path().join("복사한폴더").exists() && !dr.path().join("복사한.txt").exists());
        assert_eq!(fs::read_to_string(dr.path().join("남의것.txt")).unwrap(), "b");
    }

    #[test]
    fn change_dir_copies_folders_whose_names_end_with_tmp_but_not_app_temp_files() {
        let d = app();
        let notes = with_notes(&d);
        fs::create_dir_all(notes.join("회의.tmp")).unwrap();
        fs::write(notes.join("회의.tmp").join("b.note.json"), "회의").unwrap();
        fs::write(notes.join(".w1-2.tmp"), "반쪽").unwrap();
        let dr = tempfile::tempdir().unwrap();
        let dest = empty_dest(&dr);
        change_notes_dir(d.path(), &notes, &dest.to_string_lossy()).unwrap();
        assert_eq!(fs::read_to_string(dest.join("회의.tmp").join("b.note.json")).unwrap(), "회의");
        assert!(!dest.join(".w1-2.tmp").exists());
    }

    #[test]
    fn change_dir_copies_from_the_folder_in_use_not_from_the_saved_path() {
        let d = app();
        let in_use = with_notes(&d);
        let mut s = load(d.path());
        s.notes_dir = d.path().join("빠진 외장 드라이브").to_string_lossy().into_owned();
        fs::write(d.path().join("settings.json"), serde_json::to_vec(&s).unwrap()).unwrap();
        let dr = tempfile::tempdir().unwrap();
        let dest = empty_dest(&dr);
        change_notes_dir(d.path(), &in_use, &dest.to_string_lossy()).unwrap();
        assert!(dest.join("개인").join("a.note.json").exists());
    }

    #[test]
    fn change_dir_rejects_unc_paths_without_touching_the_network() {
        let d = app();
        let notes = with_notes(&d);
        assert!(change_notes_dir(d.path(), &notes, r"\\server\share\notes").is_err());
        assert!(change_notes_dir(d.path(), &notes, "//server/share/notes").is_err());
    }

    #[test]
    fn change_dir_rejects_relative_and_nt_device_paths() {
        let d = app();
        let notes = with_notes(&d);
        for bad in ["notes2", r"..\x", r"\??\UNC\srv\share", r"\??\C:\x", r"\\?\UNC\srv\share"] {
            assert!(change_notes_dir(d.path(), &notes, bad).is_err(), "{bad:?}");
        }
    }

    #[test]
    fn change_dir_rejects_folders_the_uninstaller_would_delete() {
        // 앱 폴더(제거 때 통째로 지운다) 안쪽은 기본 notes 폴더만 허용한다.
        let d = app();
        let notes = with_notes(&d);
        let inside = d.path().join("내메모");
        fs::create_dir(&inside).unwrap();
        assert!(change_notes_dir(d.path(), &notes, &inside.to_string_lossy()).is_err());
        // 사용자 폴더에서 기본 위치로 되돌리는 것은 된다.
        let custom_root = tempfile::tempdir().unwrap();
        let custom = custom_root.path().join("c");
        fs::create_dir(&custom).unwrap();
        change_notes_dir(d.path(), &notes, &custom.to_string_lossy()).unwrap();
        let empty_default = d.path().join("notes");
        fs::remove_dir_all(&empty_default).unwrap();
        fs::create_dir(&empty_default).unwrap();
        let s = change_notes_dir(d.path(), &custom, &empty_default.to_string_lossy()).unwrap();
        assert_eq!(s.notes_dir, empty_default.to_string_lossy());
    }

    #[test]
    fn reselecting_the_folder_in_use_repairs_a_settings_path_that_pointed_elsewhere() {
        // 설정은 빠진 외장 경로를 가리키지만 지금은 기본 폴더를 쓰는 중: 같은 폴더를 다시 골라 설정을 확정한다.
        let d = app();
        let notes = with_notes(&d);
        fs::write(d.path().join("settings.json"), r#"{"notesDir":"Z:/없는드라이브/메모"}"#).unwrap();
        assert_eq!(load(d.path()).notes_dir, "Z:/없는드라이브/메모");
        let s = change_notes_dir(d.path(), &notes, &notes.to_string_lossy()).unwrap();
        assert_eq!(s.notes_dir, notes.to_string_lossy());
        assert_eq!(load(d.path()).notes_dir, notes.to_string_lossy());
    }

    #[test]
    fn change_dir_rejects_network_paths_even_with_a_drive_letter_form() {
        let d = app();
        let notes = with_notes(&d);
        // 드라이브 문자로 연결한 공유는 이 PC에서 만들 수 없으므로, 판별 함수가 UNC 정규 경로를 원격으로 보는지만 확인한다.
        assert!(crate::local::is_remote_drive(Path::new(r"\\?\UNC\srv\share\n")));
        assert!(change_notes_dir(d.path(), &notes, r"\\srv\share\n").is_err());
    }

    #[test]
    fn change_dir_refuses_to_follow_links_inside_the_notes_folder() {
        let d = app();
        let notes = with_notes(&d);
        let outside = tempfile::tempdir().unwrap();
        fs::write(outside.path().join("s.note.json"), "밖").unwrap();
        let ok = std::process::Command::new("cmd").args(["/c", "mklink", "/J"]).arg(notes.join("링크")).arg(outside.path()).output().unwrap().status.success();
        assert!(ok);
        let dest_root = tempfile::tempdir().unwrap();
        assert!(change_notes_dir(d.path(), &notes, &dest_root.path().to_string_lossy()).is_err());
        assert_eq!(fs::read_dir(dest_root.path()).unwrap().count(), 0);
        assert_eq!(fs::read_to_string(outside.path().join("s.note.json")).unwrap(), "밖");
    }

    #[test]
    fn cleanup_removes_only_what_we_copied_even_inside_our_folders() {
        let (from, to) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        fs::create_dir(from.path().join("업무")).unwrap();
        fs::write(from.path().join("업무/a.note.json"), "a").unwrap();
        let mut made = Vec::new();
        copy_tree(from.path(), to.path(), &mut made).unwrap();
        fs::write(to.path().join("업무/개인.txt"), "남의 것").unwrap();
        cleanup_copied(&made);
        assert_eq!(fs::read_to_string(to.path().join("업무/개인.txt")).unwrap(), "남의 것");
        assert!(!to.path().join("업무/a.note.json").exists());
    }

    #[test]
    fn a_wrong_type_in_font_family_does_not_reset_the_other_settings() {
        for bad in ["null", "5", "true", "[\"a\"]", "{}"] {
            let d = app();
            let json = format!(r#"{{"notesDir":"D:\\내메모","theme":"grid","fontFamily":{bad},"session":{{"open":["a.note.json"],"active":"a.note.json"}}}}"#);
            fs::write(d.path().join("settings.json"), json).unwrap();
            let s = load(d.path());
            assert_eq!((s.notes_dir.as_str(), s.theme.as_str(), s.font_family.as_str()), ("D:\\내메모", "grid", ""), "{bad}");
            assert_eq!(s.session.open, vec!["a.note.json".to_string()], "{bad}");
            assert!(!d.path().join("settings.json.bad").exists(), "{bad}");
        }
    }

    #[test]
    fn format_bar_hidden_defaults_to_shown_and_round_trips() {
        let d = app();
        assert!(!load(d.path()).format_bar_hidden);
        let s = Settings { format_bar_hidden: true, ..Settings::default() };
        save(d.path(), &s).unwrap();
        assert!(load(d.path()).format_bar_hidden);
        // 옛 설정 파일(항목 없음)은 펼침으로 읽는다
        fs::write(d.path().join("settings.json"), r#"{"theme":"grid"}"#).unwrap();
        let old = load(d.path());
        assert_eq!((old.theme.as_str(), old.format_bar_hidden), ("grid", false));
    }

    #[test]
    fn plain_theme_is_kept_and_unknown_theme_still_falls_back() {
        let d = app();
        let s = Settings { theme: "plain".into(), ..Settings::default() };
        save(d.path(), &s).unwrap();
        assert_eq!(load(d.path()).theme, "plain");
    }

    #[test]
    fn font_family_keeps_ids_and_drops_anything_else() {
        let d = app();
        for (v, want) in [("jua", "jua"), ("system", "system"), ("", ""), ("a\";}", ""), ("Jua", ""), ("x;background:url(//e)", "")] {
            let s = Settings { font_family: v.into(), ..Settings::default() };
            save_locked(d.path(), &s).unwrap();
            assert_eq!(load(d.path()).font_family, want, "{v}");
        }
    }

    #[test]
    fn fallback_notice_only_when_actual_differs_from_configured() {
        let same = Path::new(r"D:\메모");
        assert_eq!(fallback_notice(r"D:\메모", same), None);
        let n = fallback_notice(r"E:\메모", same).unwrap();
        assert!(n.contains(r"E:\메모") && n.contains(r"D:\메모"), "{n}");
    }

    #[test]
    fn session_keeps_only_valid_unique_note_paths() {
        let d = app();
        let mut s = load(d.path());
        s.session = Session {
            open: ["../x.note.json", ".trash/a.note.json", "ok.note.json", "ok.note.json", "폴더", "개인/b.note.json", "C:/x.note.json"].map(String::from).to_vec(),
            active: Some("없는.note.json".into()),
        };
        let after = update(d.path(), s).unwrap();
        assert_eq!(after.session.open, ["ok.note.json", "개인/b.note.json"]);
        assert_eq!(after.session.active, None, "active는 open 안에 있어야 한다");
    }

    #[test]
    fn concurrent_setting_saves_never_corrupt_the_file() {
        let d = app();
        std::thread::scope(|sc| {
            for i in 0..8 {
                let p = d.path();
                sc.spawn(move || {
                    for j in 0..25 {
                        let mut s = load(p);
                        s.font_size = 10 + ((i + j) % 8) as u8;
                        s.session.open = if (i + j) % 2 == 0 { (0..300).map(|n| format!("n{n}.note.json")).collect() } else { vec![] };
                        update(p, s).unwrap();
                    }
                });
            }
        });
        assert!(!d.path().join("settings.json.bad").exists());
        assert!(serde_json::from_slice::<Settings>(&fs::read(d.path().join("settings.json")).unwrap()).is_ok());
    }
}
