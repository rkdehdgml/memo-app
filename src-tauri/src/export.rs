//! 사용자가 저장 대화상자에서 고른 곳에 마크다운(.md) 파일을 쓴다. 경로는 화면에서 오더라도 믿지 않고 다시 검사한다.
use crate::error::{Result, StoreError};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

static SEQ: AtomicU64 = AtomicU64::new(0);

/// 호출마다 다른 임시 파일 이름. 같은 곳으로 내보내기가 겹쳐도 서로의 임시 파일을 지우지 않게 한다.
fn temp_path(parent: &Path, name: &str) -> PathBuf {
    parent.join(format!(".{name}.{}-{}.tmp", std::process::id(), SEQ.fetch_add(1, Ordering::Relaxed)))
}

/// 내보내기 글자 수 상한(바이트). 개인 메모에서 나올 수 없는 크기는 거부한다.
const MAX_BYTES: usize = 50 * 1024 * 1024;
/// 새로 쓰는 내용의 상한. 메모에는 크기 제한이 없어, 저장 못 한 큰 초안도 꺼낼 수 있어야 한다.
const MAX_CONTENT_BYTES: usize = 512 * 1024 * 1024;

/// 내보낸다. 썼으면 `Ok(None)`. 이미 파일이 있는데 `approved`(사용자가 덮어쓰기를 확인한 그 파일의 표식)가 없거나
/// 달라졌으면 아무것도 쓰지 않고 `Ok(Some(지금 표식))`을 돌려줘 화면이 (다시) 확인받게 한다.
pub fn export_text(dest: &str, content: &str, approved: Option<&str>) -> Result<Option<String>> {
    if dest.starts_with("\\\\") || dest.starts_with("//") {
        return Err(StoreError::InvalidPath("네트워크 경로에는 내보낼 수 없습니다"));
    }
    let path = Path::new(dest);
    if !path.is_absolute() {
        return Err(StoreError::InvalidPath("전체 경로가 필요합니다"));
    }
    if crate::local::is_remote_drive(path) {
        return Err(StoreError::InvalidPath("네트워크 드라이브에는 내보낼 수 없습니다"));
    }
    // .md만 쓴다: 설정·메모 파일(.json)을 덮어쓰는 데 쓰이지 못하게 한다.
    if !path.extension().is_some_and(|e| e.eq_ignore_ascii_case("md")) {
        return Err(StoreError::InvalidPath(".md 파일만 만들 수 있습니다"));
    }
    if content.len() > MAX_CONTENT_BYTES {
        return Err(StoreError::InvalidPath("내용이 너무 큽니다"));
    }
    path.parent().filter(|p| p.is_dir()).ok_or(StoreError::InvalidPath("저장할 폴더가 없습니다"))?;
    if path.is_dir() {
        return Err(StoreError::InvalidPath("같은 이름의 폴더가 있습니다"));
    }
    // 표식을 만들려면 읽어야 하므로, 너무 큰 파일은 읽지도 덮지도 않는다.
    if fs::metadata(path).is_ok_and(|m| m.len() > MAX_BYTES as u64) {
        return Err(StoreError::InvalidPath("기존 파일이 너무 커서 덮어쓸 수 없습니다. 다른 이름으로 저장하세요"));
    }
    match stamp(path) {
        // 배타 생성: 확인받지 않은 파일은 언제 생겼든 덮지 않는다.
        None => match publish(path, content, false, None) {
            Err(e) => stamp(path).filter(|now| now != TOO_BIG).map_or(Err(e), |now| Ok(Some(now))),
            Ok(()) => Ok(None),
        },
        // 읽는 사이 커진 파일은 내용을 식별할 수 없으므로 승인 대상이 아니다.
        Some(now) if now == TOO_BIG => Err(StoreError::InvalidPath("기존 파일이 너무 커서 덮어쓸 수 없습니다. 다른 이름으로 저장하세요")),
        Some(now) if approved == Some(now.as_str()) => publish(path, content, true, Some(&now)).map(|_| None),
        Some(now) => Ok(Some(now)),
    }
}

const TOO_BIG: &str = "too-big";

/// 파일이 그대로인지 알아보는 표식(크기와 내용 해시). 없으면 None.
fn stamp(path: &Path) -> Option<String> {
    use std::hash::{Hash, Hasher};
    use std::io::Read;
    // 읽는 사이 커져도 상한까지만 읽는다. 상한을 넘으면 어떤 승인과도 같지 않은 표식이 된다.
    let mut bytes = Vec::new();
    std::io::Read::take(fs::File::open(path).ok()?, MAX_BYTES as u64 + 1).read_to_end(&mut bytes).ok()?;
    if bytes.len() > MAX_BYTES {
        return Some(TOO_BIG.into());
    }
    let mut h = std::collections::hash_map::DefaultHasher::new();
    bytes.hash(&mut h);
    Some(format!("{}-{:x}", bytes.len(), h.finish()))
}

/// 파일을 만든다. `replace`가 false(없던 파일)면 배타 생성으로 그 사이 생긴 파일을 덮지 않고,
/// true면 임시 파일에 다 쓴 뒤 교체해 중간에 실패해도 기존 파일이 반쯤 바뀌지 않게 한다.
fn publish(path: &Path, content: &str, replace: bool, seen: Option<&str>) -> Result<()> {
    if !replace {
        let mut f = fs::File::create_new(path).map_err(|e| match e.kind() {
            std::io::ErrorKind::AlreadyExists => StoreError::InvalidPath("같은 이름의 파일이 그 사이 생겼습니다. 다시 내보내세요"),
            _ => e.into(),
        })?;
        if let Err(e) = f.write_all(content.as_bytes()).and_then(|_| f.sync_all()) {
            drop(f);
            let _ = fs::remove_file(path); // 우리가 방금 만든 파일이다
            return Err(e.into());
        }
        return Ok(());
    }
    let parent = path.parent().ok_or(StoreError::InvalidPath("저장할 폴더가 없습니다"))?;
    let name = path.file_name().ok_or(StoreError::InvalidPath("파일 이름이 없습니다"))?.to_string_lossy();
    let tmp = temp_path(parent, &name);
    let mut f = fs::File::create_new(&tmp)?; // 우리가 만든 파일이 아니면 건드리지 않는다
    let written = f.write_all(content.as_bytes()).and_then(|_| f.sync_all());
    drop(f);
    let replaced = written.and_then(|_| {
        // 임시 파일을 쓰는 사이 대상이 바뀌었으면 교체하지 않는다.
        if seen.is_some() && stamp(path).as_deref() != seen {
            return Err(std::io::Error::other("그 사이 파일이 바뀌었습니다. 다시 내보내세요"));
        }
        fs::rename(&tmp, path)
    });
    if let Err(e) = replaced {
        let _ = fs::remove_file(&tmp);
        return Err(e.into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_utf8_and_overwrites_without_leaving_temp_files() {
        let d = tempfile::tempdir().unwrap();
        let f = d.path().join("메모.md");
        export_text(f.to_str().unwrap(), "# 안녕\n", None).unwrap();
        let seen = export_text(f.to_str().unwrap(), "둘째\n", None).unwrap().unwrap();
        export_text(f.to_str().unwrap(), "둘째\n", Some(&seen)).unwrap();
        assert_eq!(fs::read_to_string(&f).unwrap(), "둘째\n");
        assert_eq!(fs::read_dir(d.path()).unwrap().count(), 1);
    }

    #[test]
    fn temp_names_differ_per_call_so_overlapping_exports_cannot_clobber_each_other() {
        let d = Path::new("x");
        assert_ne!(temp_path(d, "a.md"), temp_path(d, "a.md"));
    }

    #[test]
    fn a_new_file_is_never_replaced_if_someone_created_it_in_the_meantime() {
        let d = tempfile::tempdir().unwrap();
        let f = d.path().join("새.md");
        fs::write(&f, "남이 만든 파일").unwrap();
        // 호출 시점에는 없던 파일(replace=false)이 쓰기 직전에 생긴 상황
        assert!(publish(&f, "내용", false, None).is_err());
        assert_eq!(fs::read_to_string(&f).unwrap(), "남이 만든 파일");
        assert_eq!(fs::read_dir(d.path()).unwrap().count(), 1, "임시 파일도 남기지 않는다");
        // 사용자가 대화상자에서 덮어쓰기를 확인한 파일(replace=true)은 교체한다.
        publish(&f, "내용", true, None).unwrap();
        assert_eq!(fs::read_to_string(&f).unwrap(), "내용");
    }

    #[test]
    fn overwrite_is_approved_for_the_file_that_was_seen_only() {
        let d = tempfile::tempdir().unwrap();
        let f = d.path().join("a.md");
        let p = f.to_str().unwrap();
        fs::write(&f, "원래").unwrap();
        let seen = export_text(p, "새", None).unwrap().expect("쓰지 않고 본 파일을 알린다");
        assert_eq!(fs::read_to_string(&f).unwrap(), "원래");
        fs::write(&f, "확인창이 떠 있는 사이 바뀐 내용").unwrap();
        let again = export_text(p, "새", Some(&seen)).unwrap().expect("바뀌었으면 다시 묻는다");
        assert_eq!(fs::read_to_string(&f).unwrap(), "확인창이 떠 있는 사이 바뀐 내용");
        assert_eq!(export_text(p, "새", Some(&again)).unwrap(), None);
        assert_eq!(fs::read_to_string(&f).unwrap(), "새");
    }

    #[test]
    fn same_size_and_time_but_different_content_is_asked_again() {
        let d = tempfile::tempdir().unwrap();
        let f = d.path().join("a.md");
        let p = f.to_str().unwrap();
        fs::write(&f, "AAAA").unwrap();
        let time = fs::metadata(&f).unwrap().modified().unwrap();
        let seen = export_text(p, "새", None).unwrap().unwrap();
        fs::write(&f, "BBBB").unwrap();
        fs::File::options().write(true).open(&f).unwrap().set_modified(time).unwrap();
        assert!(export_text(p, "새", Some(&seen)).unwrap().is_some());
        assert_eq!(fs::read_to_string(&f).unwrap(), "BBBB");
    }

    #[test]
    fn a_huge_existing_file_is_not_read_or_overwritten() {
        let d = tempfile::tempdir().unwrap();
        let f = d.path().join("big.md");
        fs::File::create(&f).unwrap().set_len(MAX_BYTES as u64 + 1).unwrap();
        assert!(export_text(f.to_str().unwrap(), "x", None).is_err());
        assert_eq!(fs::metadata(&f).unwrap().len(), MAX_BYTES as u64 + 1);
    }

    #[test]
    fn a_new_file_may_be_larger_than_what_can_be_overwritten() {
        let d = tempfile::tempdir().unwrap();
        let f = d.path().join("a.md");
        export_text(f.to_str().unwrap(), &"a".repeat(MAX_BYTES + 1024), None).unwrap();
        assert_eq!(fs::metadata(&f).unwrap().len(), MAX_BYTES as u64 + 1024);
    }

    #[test]
    fn uppercase_extension_is_fine() {
        let d = tempfile::tempdir().unwrap();
        assert!(export_text(d.path().join("a.MD").to_str().unwrap(), "x", None).is_ok());
    }

    #[test]
    fn rejects_relative_unc_wrong_extension_and_missing_folder() {
        let d = tempfile::tempdir().unwrap();
        assert!(export_text("a.md", "x", None).is_err());
        assert!(export_text("\\\\서버\\공유\\a.md", "x", None).is_err());
        assert!(export_text("//서버/공유/a.md", "x", None).is_err());
        assert!(export_text(d.path().join("settings.json").to_str().unwrap(), "x", None).is_err());
        assert!(export_text(d.path().join("a.note.json").to_str().unwrap(), "x", None).is_err());
        assert!(export_text(d.path().join("없는폴더/a.md").to_str().unwrap(), "x", None).is_err());
        assert_eq!(fs::read_dir(d.path()).unwrap().count(), 0); // 아무것도 만들지 않았다
    }

    #[test]
    fn refuses_to_replace_a_folder() {
        let d = tempfile::tempdir().unwrap();
        fs::create_dir(d.path().join("폴더.md")).unwrap();
        assert!(export_text(d.path().join("폴더.md").to_str().unwrap(), "x", None).is_err());
        assert!(d.path().join("폴더.md").is_dir());
    }
}
