//! 하루 한 번 메모 폴더를 `%APPDATA%\Note\backups\<날짜>`로 복사해 두고, 최근 7개만 남긴다. 되돌리기도 여기서 한다.
use crate::error::{Result, StoreError};
use crate::store::{self, EXT};
use chrono::NaiveDate;
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};

/// 남겨 둘 백업 개수.
const KEEP: usize = 7;
const DATE_FMT: &str = "%Y-%m-%d";

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct BackupItem {
    pub id: String,
    pub date: String,
}

fn root_of(app_dir: &Path) -> PathBuf {
    app_dir.join("backups")
}

/// `2026-12-03` 모양만 받는다(경로 문자·`..` 차단). 우리가 만든 이름과 글자까지 같아야 한다.
fn parse_id(id: &str) -> Result<NaiveDate> {
    NaiveDate::parse_from_str(id, DATE_FMT)
        .ok()
        .filter(|d| d.format(DATE_FMT).to_string() == id)
        .ok_or(StoreError::InvalidName("올바르지 않은 백업 항목입니다"))
}

/// 백업 폴더와 메모 폴더가 서로 안에 들어 있으면 복사가 끝없이 커지므로 거부한다.
fn guard_nesting(root: &Path, notes: &Path) -> Result<()> {
    let (r, n) = (root.canonicalize()?, notes.canonicalize()?);
    if r.starts_with(&n) || n.starts_with(&r) {
        return Err(StoreError::InvalidPath("백업 폴더와 메모 폴더가 겹쳐 있습니다"));
    }
    Ok(())
}

/// 복원을 시작할 때 만들고 끝나면(성공·되돌리기) 지우는 표식. 남아 있으면 복원 도중 앱이 멈춘 것이다.
const RESTORE_MARKER: &str = ".restore-in-progress";

/// 복원이 중간에 끊긴 적이 있으면 안내문을 돌려준다. 읽기만 하며, 사용자가 확인(`dismiss_restore_notice`)할 때까지 표식을 남긴다.
/// 끊긴 복원의 원래 메모는 `.before-restore-*` 폴더에 그대로 있으므로 지우지 않고 위치만 알린다.
pub fn peek_interrupted_restore(notes_dir: &Path) -> Option<String> {
    let marked = fs::read_to_string(notes_dir.join(RESTORE_MARKER)).ok()?;
    let kept = marked.lines().collect::<Vec<_>>().join("', '");
    Some(format!(
        "이전에 백업 복원이 중간에 멈춘 흔적이 있습니다. 복원 전에 있던 메모는 저장 위치의 '{}' 폴더에 그대로 남아 있으니, 빠진 메모가 있으면 거기서 꺼내 쓰세요.",
        kept
    ))
}

/// 표식은 한 줄에 보존 폴더 하나다. 끝난 복원의 줄만 빼서, 확인받지 못한 이전 중단 기록은 남긴다.
fn add_mark(marker: &Path, name: &str) -> std::io::Result<()> {
    let mut s = fs::read_to_string(marker).unwrap_or_default();
    if !s.is_empty() && !s.ends_with('\n') {
        s.push('\n');
    }
    s.push_str(name);
    s.push('\n');
    fs::write(marker, s)
}

fn remove_mark(marker: &Path, name: &str) {
    let rest: String = fs::read_to_string(marker).unwrap_or_default().lines().filter(|l| *l != name).map(|l| format!("{l}\n")).collect();
    let _ = if rest.is_empty() { fs::remove_file(marker) } else { fs::write(marker, rest) };
}

/// 사용자가 확인한 안내(`shown`)가 지금 표식의 것일 때만 지운다. 그 뒤에 생긴 표식은 남긴다.
pub fn dismiss_restore_notice(notes_dir: &Path, shown: &str) {
    if peek_interrupted_restore(notes_dir).is_some_and(|n| shown.contains(&n)) {
        let _ = fs::remove_file(notes_dir.join(RESTORE_MARKER));
    }
}

/// 오래된 백업을 지워 가장 최근 `KEEP`개만 남긴다.
fn prune(root: &Path) {
    let all = dated(root);
    for (_, p) in all.iter().take(all.len().saturating_sub(KEEP)) {
        let _ = fs::remove_dir_all(p); // 가장 오래된 것부터
    }
}

fn is_hidden(name: &str) -> bool {
    name.starts_with('.') // .trash, .before-restore-*, 임시 파일
}

/// 폴더와 `.note.json`만 복사한다. 숨김 항목과 링크는 건너뛴다(링크는 따라가지 않는다).
fn copy_tree(src: &Path, dst: &Path) -> Result<()> {
    fs::create_dir(dst)?;
    for e in fs::read_dir(src)? {
        let e = e?;
        let name = e.file_name().to_string_lossy().into_owned();
        if is_hidden(&name) {
            continue;
        }
        let ty = e.file_type()?;
        if ty.is_dir() {
            copy_tree(&e.path(), &dst.join(&name))?;
        } else if ty.is_file() && name.ends_with(EXT) {
            fs::copy(e.path(), dst.join(&name))?;
        }
    }
    Ok(())
}

fn dated(root: &Path) -> Vec<(NaiveDate, PathBuf)> {
    let Ok(rd) = fs::read_dir(root) else { return Vec::new() };
    let mut v: Vec<_> = rd
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
        .filter_map(|e| parse_id(&e.file_name().to_string_lossy()).ok().map(|d| (d, e.path())))
        .collect();
    v.sort();
    v
}

/// 오늘 백업이 없을 때만 만든다. 만들었으면 그 id, 이미 있으면 None.
pub fn run_if_due(app_dir: &Path, notes_dir: &Path, today: NaiveDate) -> Result<Option<String>> {
    let root = root_of(app_dir);
    fs::create_dir_all(&root)?;
    guard_nesting(&root, notes_dir)?;
    // 이전에 중간에 멈춘 흔적(.partial)은 치운다. 우리가 만든 이름만 대상이다.
    for e in fs::read_dir(&root)?.flatten() {
        let n = e.file_name().to_string_lossy().into_owned();
        if n.starts_with('.') && n.ends_with(".partial") {
            let _ = fs::remove_dir_all(e.path());
        }
    }
    let id = today.format(DATE_FMT).to_string();
    let target = root.join(&id);
    if target.exists() {
        prune(&root); // 오늘 것이 이미 있어도 보관 개수는 맞춘다
        return Ok(None);
    }
    let tmp = root.join(format!(".{id}.partial"));
    // 복사하는 동안 앱 안의 저장·이름 변경이 끼어들지 않게 한다(반쯤 바뀐 상태가 담기지 않도록).
    let copied = {
        let _g = store::lock();
        copy_tree(notes_dir, &tmp)
    };
    if let Err(e) = copied.and_then(|_| fs::rename(&tmp, &target).map_err(StoreError::from)) {
        let _ = fs::remove_dir_all(&tmp);
        return Err(e);
    }
    prune(&root);
    Ok(Some(id))
}

pub fn list(app_dir: &Path) -> Result<Vec<BackupItem>> {
    Ok(dated(&root_of(app_dir))
        .into_iter()
        .rev()
        .map(|(d, _)| {
            let s = d.format(DATE_FMT).to_string();
            BackupItem { id: s.clone(), date: s }
        })
        .collect())
}

/// 백업으로 되돌린다. 지금 메모는 지우지 않고 `.before-restore-<시각>`으로 옮겨 둔다. 중간에 실패하면 원래대로 돌려놓는다.
pub fn restore(app_dir: &Path, notes_dir: &Path, id: &str) -> Result<()> {
    parse_id(id)?;
    let src = root_of(app_dir).join(id);
    if !src.symlink_metadata().is_ok_and(|m| m.is_dir()) {
        return Err(StoreError::NotFound);
    }
    guard_nesting(&root_of(app_dir), notes_dir)?;
    let _g = store::lock();
    let stamp = chrono::Utc::now().format("%Y%m%d-%H%M%S").to_string();
    let mut keep = notes_dir.join(format!(".before-restore-{stamp}"));
    for n in 2.. {
        if !keep.exists() {
            break;
        }
        keep = notes_dir.join(format!(".before-restore-{stamp}-{n}"));
    }
    fs::create_dir(&keep)?;
    let marker = notes_dir.join(RESTORE_MARKER);
    let kept_name = keep.file_name().unwrap_or_default().to_string_lossy().into_owned();
    add_mark(&marker, &kept_name)?;

    let mut moved: Vec<String> = Vec::new();
    let mut created: Vec<PathBuf> = Vec::new();
    let result = (|| -> Result<()> {
        for e in fs::read_dir(notes_dir)? {
            let name = e?.file_name().to_string_lossy().into_owned();
            if is_hidden(&name) {
                continue;
            }
            fs::rename(notes_dir.join(&name), keep.join(&name))?;
            moved.push(name);
        }
        for e in fs::read_dir(&src)? {
            let e = e?;
            let name = e.file_name().to_string_lossy().into_owned();
            if is_hidden(&name) {
                continue; // 숨김 항목은 복원하지 않는다(이미 있는 숨김 항목과 겹쳐 지우는 일을 막는다)
            }
            if e.file_type()?.is_symlink() {
                continue; // 백업은 링크를 담지 않는다. 밖에서 넣은 링크는 따라가지 않는다
            }
            let to = notes_dir.join(&name);
            created.push(to.clone());
            if e.file_type()?.is_dir() {
                copy_tree(&e.path(), &to)?;
            } else {
                fs::copy(e.path(), &to)?;
            }
        }
        Ok(())
    })();

    if let Err(err) = result {
        // 되돌리기: 우리가 만든 것만 지우고, 옮겨 둔 것을 제자리로.
        for p in &created {
            let _ = if p.is_dir() { fs::remove_dir_all(p) } else { fs::remove_file(p) };
        }
        let mut all_back = true;
        for name in &moved {
            all_back &= fs::rename(keep.join(name), notes_dir.join(name)).is_ok();
        }
        let _ = fs::remove_dir(&keep); // 비어 있을 때만 지워진다
        if all_back {
            remove_mark(&marker, &kept_name); // 원상복구에 실패했으면 표식을 남겨 다음 시작 때 위치를 알린다
        }
        return Err(err);
    }
    remove_mark(&marker, &kept_name);
    Ok(())
}

/// 시작할 때와 그 뒤 6시간마다 오늘 백업이 없으면 만든다. 실패해도 앱은 계속 쓰고, 다음 주기에 다시 시도한다.
pub fn schedule(app: tauri::AppHandle) {
    use tauri::Manager;
    std::thread::spawn(move || {
        loop {
            if let (Some(dir), Some(root)) = (app.try_state::<crate::commands::AppDir>(), app.try_state::<crate::commands::NotesRoot>()) {
                match run_if_due(&dir.0, &root.get(), chrono::Local::now().date_naive()) {
                    Ok(Some(id)) => eprintln!("백업을 만들었습니다: {id}"),
                    Ok(None) => {}
                    Err(e) => eprintln!("백업하지 못했습니다: {e}"),
                }
            }
            std::thread::sleep(std::time::Duration::from_secs(6 * 60 * 60));
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    fn day(d: u32) -> NaiveDate {
        NaiveDate::from_ymd_opt(2026, 12, d).unwrap()
    }

    fn setup() -> (TempDir, PathBuf, PathBuf) {
        let t = tempfile::tempdir().unwrap();
        let (app, notes) = (t.path().join("app"), t.path().join("notes"));
        fs::create_dir_all(notes.join("개인/일기")).unwrap();
        fs::write(notes.join("a.note.json"), "A").unwrap();
        fs::write(notes.join("개인/일기/b.note.json"), "B").unwrap();
        (t, app, notes)
    }

    fn read(p: PathBuf) -> String {
        fs::read_to_string(p).unwrap()
    }

    #[test]
    fn second_call_on_the_same_day_does_nothing() {
        let (_t, app, notes) = setup();
        assert_eq!(run_if_due(&app, &notes, day(1)).unwrap().as_deref(), Some("2026-12-01"));
        assert_eq!(run_if_due(&app, &notes, day(1)).unwrap(), None);
        assert_eq!(list(&app).unwrap().len(), 1);
    }

    #[test]
    fn keeps_only_the_newest_seven() {
        let (_t, app, notes) = setup();
        for d in 1..=8 {
            run_if_due(&app, &notes, day(d)).unwrap();
        }
        let ids: Vec<_> = list(&app).unwrap().into_iter().map(|b| b.id).collect();
        assert_eq!(ids.len(), 7);
        assert_eq!(ids[0], "2026-12-08"); // 최신이 먼저
        assert!(!ids.contains(&"2026-12-01".to_string()));
    }

    #[test]
    fn prunes_old_backups_even_when_todays_already_exists() {
        let (_t, app, notes) = setup();
        for d in 1..=9 {
            fs::create_dir_all(app.join(format!("backups/2026-12-{d:02}"))).unwrap();
        }
        assert_eq!(run_if_due(&app, &notes, day(9)).unwrap(), None);
        assert_eq!(list(&app).unwrap().len(), 7);
    }

    #[test]
    fn restore_never_deletes_what_was_already_there_when_a_backup_has_a_hidden_entry() {
        let (_t, app, notes) = setup();
        run_if_due(&app, &notes, day(1)).unwrap();
        fs::create_dir_all(app.join("backups/2026-12-01/.keep")).unwrap(); // 밖에서 손댄 백업
        fs::create_dir_all(notes.join(".keep")).unwrap();
        fs::write(notes.join(".keep/x"), "소중").unwrap();
        restore(&app, &notes, "2026-12-01").unwrap();
        assert_eq!(read(notes.join(".keep/x")), "소중");
        assert!(!notes.join(".keep/.keep").exists(), "숨김 항목은 복원하지 않는다");
    }

    #[test]
    fn an_interrupted_restore_is_reported_until_dismissed_and_a_normal_one_leaves_no_trace() {
        let (_t, app, notes) = setup();
        run_if_due(&app, &notes, day(1)).unwrap();
        restore(&app, &notes, "2026-12-01").unwrap();
        assert_eq!(peek_interrupted_restore(&notes), None);
        fs::write(notes.join(RESTORE_MARKER), ".before-restore-20261201-000000").unwrap();
        let n = peek_interrupted_restore(&notes).unwrap();
        assert!(n.contains(".before-restore-20261201-000000"), "{n}");
        assert!(peek_interrupted_restore(&notes).is_some(), "읽기만으로는 사라지지 않는다");
        dismiss_restore_notice(&notes, &n);
        assert_eq!(peek_interrupted_restore(&notes), None);
    }

    #[test]
    fn dismissing_an_old_notice_keeps_a_newer_restore_marker() {
        let (_t, _app, notes) = setup();
        fs::write(notes.join(RESTORE_MARKER), ".before-restore-1").unwrap();
        let old = peek_interrupted_restore(&notes).unwrap();
        fs::write(notes.join(RESTORE_MARKER), ".before-restore-2").unwrap();
        dismiss_restore_notice(&notes, &old);
        assert!(peek_interrupted_restore(&notes).unwrap().contains(".before-restore-2"));
        let shown = format!("다른 안내. {}", peek_interrupted_restore(&notes).unwrap());
        dismiss_restore_notice(&notes, &shown);
        assert_eq!(peek_interrupted_restore(&notes), None);
    }

    #[test]
    fn a_later_restore_does_not_erase_an_unacknowledged_interrupted_one() {
        let (_t, app, notes) = setup();
        run_if_due(&app, &notes, day(1)).unwrap();
        fs::write(notes.join(RESTORE_MARKER), ".before-restore-first\n").unwrap();
        restore(&app, &notes, "2026-12-01").unwrap();
        let n = peek_interrupted_restore(&notes).expect("첫 안내가 남아야 한다");
        assert!(n.contains(".before-restore-first"), "{n}");
        assert_eq!(n.matches(".before-restore-").count(), 1, "성공한 복원은 안내에 없다: {n}");
    }

    #[test]
    fn a_marker_without_a_trailing_newline_is_not_glued_to_the_next() {
        let d = tempfile::tempdir().unwrap();
        let m = d.path().join("m");
        fs::write(&m, ".before-restore-A").unwrap();
        add_mark(&m, ".before-restore-B").unwrap();
        remove_mark(&m, ".before-restore-B");
        assert_eq!(fs::read_to_string(&m).unwrap(), ".before-restore-A\n");
    }

    #[test]
    fn backup_has_notes_and_folders_but_not_trash_hidden_or_temp_files() {
        let (_t, app, notes) = setup();
        fs::create_dir_all(notes.join(".trash/1-1")).unwrap();
        fs::write(notes.join(".trash/1-1/item"), "T").unwrap();
        fs::write(notes.join(".w1-1.tmp"), "X").unwrap();
        fs::write(notes.join("메모.txt"), "not a note").unwrap();
        run_if_due(&app, &notes, day(1)).unwrap();
        let b = app.join("backups/2026-12-01");
        assert_eq!(read(b.join("a.note.json")), "A");
        assert_eq!(read(b.join("개인/일기/b.note.json")), "B");
        assert!(!b.join(".trash").exists() && !b.join(".w1-1.tmp").exists() && !b.join("메모.txt").exists());
    }

    #[test]
    fn restore_brings_back_the_backup_and_keeps_the_current_notes_aside() {
        let (_t, app, notes) = setup();
        run_if_due(&app, &notes, day(1)).unwrap();
        fs::write(notes.join("a.note.json"), "A-수정").unwrap();
        fs::write(notes.join("새.note.json"), "N").unwrap();
        fs::create_dir_all(notes.join(".trash/1-1")).unwrap();
        fs::write(notes.join(".trash/1-1/item"), "T").unwrap();
        restore(&app, &notes, "2026-12-01").unwrap();
        assert_eq!(read(notes.join("a.note.json")), "A");
        assert_eq!(read(notes.join("개인/일기/b.note.json")), "B");
        assert!(!notes.join("새.note.json").exists());
        assert_eq!(read(notes.join(".trash/1-1/item")), "T"); // 휴지통은 건드리지 않는다
        let kept: Vec<_> = fs::read_dir(&notes)
            .unwrap()
            .flatten()
            .filter(|e| e.file_name().to_string_lossy().starts_with(".before-restore-"))
            .collect();
        assert_eq!(kept.len(), 1);
        assert_eq!(read(kept[0].path().join("a.note.json")), "A-수정");
        assert_eq!(read(kept[0].path().join("새.note.json")), "N");
    }

    #[test]
    fn restoring_twice_in_one_second_keeps_both_preserved_copies() {
        let (_t, app, notes) = setup();
        run_if_due(&app, &notes, day(1)).unwrap();
        restore(&app, &notes, "2026-12-01").unwrap();
        restore(&app, &notes, "2026-12-01").unwrap();
        let n = fs::read_dir(&notes).unwrap().flatten().filter(|e| e.file_name().to_string_lossy().starts_with(".before-restore-")).count();
        assert_eq!(n, 2);
    }

    #[test]
    fn restore_of_a_missing_or_malformed_id_fails_and_leaves_notes_alone() {
        let (_t, app, notes) = setup();
        run_if_due(&app, &notes, day(1)).unwrap();
        assert_eq!(restore(&app, &notes, "2026-12-09"), Err(StoreError::NotFound));
        for bad in ["..", "../notes", "2026-12-1", "2026-13-01", "", "2026-12-01/..", "x"] {
            assert!(matches!(restore(&app, &notes, bad), Err(StoreError::InvalidName(_))), "{bad}");
        }
        assert_eq!(read(notes.join("a.note.json")), "A");
        assert!(fs::read_dir(&notes).unwrap().flatten().all(|e| !e.file_name().to_string_lossy().starts_with(".before")));
    }

    /// 복사 단계에서 실패하면(백업 파일 하나를 다른 프로그램이 독점 중) 현재 메모가 그대로 돌아와야 한다.
    #[cfg(windows)]
    #[test]
    fn a_failed_restore_puts_everything_back() {
        use std::os::windows::fs::OpenOptionsExt;
        let (_t, app, notes) = setup();
        run_if_due(&app, &notes, day(1)).unwrap();
        fs::write(notes.join("현재.note.json"), "현재").unwrap();
        fs::write(notes.join("a.note.json"), "A-수정").unwrap();
        let locked = app.join("backups/2026-12-01/개인/일기/b.note.json");
        let _hold = fs::OpenOptions::new().read(true).share_mode(0).open(&locked).unwrap(); // 독점으로 열어 둔다
        assert!(restore(&app, &notes, "2026-12-01").is_err());
        assert_eq!(read(notes.join("현재.note.json")), "현재");
        assert_eq!(read(notes.join("a.note.json")), "A-수정");
        assert_eq!(read(notes.join("개인/일기/b.note.json")), "B");
        assert!(fs::read_dir(&notes).unwrap().flatten().all(|e| !e.file_name().to_string_lossy().starts_with(".before-restore-")));
    }

    #[test]
    fn leftover_partial_folder_is_cleaned_and_does_not_block_a_new_backup() {
        let (_t, app, notes) = setup();
        let root = app.join("backups");
        fs::create_dir_all(root.join(".2026-12-01.partial")).unwrap();
        fs::write(root.join(".2026-12-01.partial/junk"), "x").unwrap();
        assert!(run_if_due(&app, &notes, day(1)).unwrap().is_some());
        assert!(!root.join(".2026-12-01.partial").exists());
        assert_eq!(read(root.join("2026-12-01/a.note.json")), "A");
    }

    #[test]
    fn pruning_never_touches_folders_that_are_not_dated_backups() {
        let (_t, app, notes) = setup();
        fs::create_dir_all(app.join("backups/내가 둔 폴더")).unwrap();
        for d in 1..=9 {
            run_if_due(&app, &notes, day(d)).unwrap();
        }
        assert!(app.join("backups/내가 둔 폴더").exists());
        assert_eq!(list(&app).unwrap().len(), 7);
    }

    #[test]
    fn refuses_when_the_backup_folder_and_notes_folder_overlap() {
        let (_t, app, _notes) = setup();
        // 메모 폴더를 앱 폴더 자체로 지정한 경우: backups가 그 안에 있어 끝없이 복사된다.
        assert!(matches!(run_if_due(&app, &app, day(1)), Err(StoreError::InvalidPath(_))));
        assert!(!app.join("backups/2026-12-01").exists());
    }

    #[test]
    fn missing_notes_folder_is_an_error_not_an_empty_backup() {
        let (t, app, _notes) = setup();
        assert!(run_if_due(&app, &t.path().join("없음"), day(1)).is_err());
        assert!(list(&app).unwrap().is_empty());
    }
}
