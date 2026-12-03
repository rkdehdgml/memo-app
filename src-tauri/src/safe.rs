//! 경계 검증의 단일 지점: IPC로 들어오는 이름·경로는 전부 여기를 거친다.
use crate::error::{Result, StoreError};
use std::path::{Path, PathBuf};

/// 사용자가 입력하는 이름(메모 제목·폴더 이름)의 최대 길이. UTF-16 코드 단위.
const MAX_NAME_UNITS: usize = 200;
/// 경로 한 성분(확장자·중복 번호 포함)의 NTFS 한도. UTF-16 코드 단위.
const MAX_COMPONENT_UNITS: usize = 255;

fn units(s: &str) -> usize {
    s.encode_utf16().count()
}

fn check(name: &str, max_units: usize) -> Result<String> {
    let name = name.trim();
    if name.is_empty() {
        return Err(StoreError::InvalidName("비어 있습니다"));
    }
    if units(name) > max_units {
        return Err(StoreError::InvalidName("너무 깁니다"));
    }
    if name.chars().any(|c| c.is_control() || "\\/:*?\"<>|".contains(c)) {
        return Err(StoreError::InvalidName("\\ / : * ? \" < > | 문자와 제어 문자는 쓸 수 없습니다"));
    }
    if name.starts_with('.') || name.ends_with('.') {
        return Err(StoreError::InvalidName("점(.)으로 시작하거나 끝날 수 없습니다"));
    }
    // 확장자가 붙어도 장치 이름이다(NUL.txt). Windows는 COM¹ 같은 위 첨자 번호도 장치로 본다.
    let stem = name.split('.').next().unwrap_or(name).to_uppercase();
    let reserved = matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || ["COM", "LPT"].iter().any(|p| {
            stem.strip_prefix(p).is_some_and(|n| {
                let mut it = n.chars();
                matches!((it.next(), it.next()), (Some('1'..='9' | '¹' | '²' | '³'), None))
            })
        });
    if reserved {
        return Err(StoreError::InvalidName("Windows 예약 이름입니다"));
    }
    Ok(name.to_string())
}

/// 앞뒤 공백을 지운 이름을 돌려준다. 쓸 수 없으면 Err.
pub fn validate_name(name: &str) -> Result<String> {
    check(name, MAX_NAME_UNITS)
}

/// 디스크를 보지 않고 이름 규칙만으로 `/` 구분 상대 경로가 쓸 만한지 본다(저장해 둘 값 거르기용).
pub fn is_valid_rel(rel: &str) -> bool {
    !rel.is_empty() && rel.split('/').all(|p| check(p, MAX_COMPONENT_UNITS).is_ok_and(|ok| ok == p))
}

/// `/` 구분 상대 경로를 root 아래 실제 경로로 바꾼다. 벗어나거나 숨김(.)·절대 경로면 Err.
/// 아직 없는 경로도 이미 있는 가장 가까운 상위 폴더가 root 안인지(링크 포함) 확인한다.
pub fn resolve_rel(root: &Path, rel: &str) -> Result<PathBuf> {
    const BAD: fn(&'static str) -> StoreError = StoreError::InvalidPath;
    let base = root.canonicalize().map_err(|_| BAD("저장 폴더를 찾을 수 없습니다"))?;
    let mut out = root.to_path_buf();
    if !rel.is_empty() {
        for part in rel.split('/') {
            // 구성 요소는 이름 규칙을 그대로 통과해야 한다(앞뒤 공백 없음, `..`·`.trash`·`C:` 거부).
            match check(part, MAX_COMPONENT_UNITS) {
                Ok(ok) if ok == part => out.push(part),
                _ => return Err(BAD("허용되지 않는 경로입니다")),
            }
        }
    }
    let mut probe = out.as_path();
    while !probe.exists() {
        probe = probe.parent().ok_or(BAD("허용되지 않는 경로입니다"))?;
    }
    let real = probe.canonicalize().map_err(|_| BAD("경로를 확인할 수 없습니다"))?;
    let inside = real.strip_prefix(&base).map_err(|_| BAD("저장 폴더 밖을 가리킵니다"))?;
    // 링크가 .trash 같은 숨김 폴더를 가리켜도 거부한다.
    if inside.components().any(|c| c.as_os_str().to_string_lossy().starts_with('.')) {
        return Err(BAD("숨김 폴더는 쓸 수 없습니다"));
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn validate_name_rejects_bad_names() {
        for bad in [
            "a:b", "a\\b", "a/b", "  ", "", "CON", "con", "NUL.txt", "a*", "a?", "a\"b", "a<b",
            "a>b", "a|b", ".hidden", "끝점.", "a\u{0007}", "COM¹", "lpt².txt", "COM³.note.json",
        ] {
            assert!(validate_name(bad).is_err(), "{bad:?} 는 거부돼야 한다");
        }
        assert!(validate_name(&"가".repeat(201)).is_err());
        assert!(validate_name(&"😀".repeat(101)).is_err(), "UTF-16 단위로 센다");
    }

    #[test]
    fn validate_name_trims_and_accepts_korean() {
        assert_eq!(validate_name(" 회의록 ").unwrap(), "회의록");
        assert_eq!(validate_name(&"가".repeat(200)).unwrap().chars().count(), 200);
        assert_eq!(validate_name("2026 상반기 계획").unwrap(), "2026 상반기 계획");
    }

    #[test]
    fn resolve_rel_stays_under_root() {
        let d = tempfile::tempdir().unwrap();
        let root = d.path();
        for bad in [
            "..\\x", "../x", "a/../../x", "C:\\Windows", "C:/Windows", "/etc", "\\\\srv\\share",
            ".trash/a", "a/.trash/b", "a//b",
        ] {
            assert!(resolve_rel(root, bad).is_err(), "{bad:?} 는 거부돼야 한다");
        }
        assert_eq!(resolve_rel(root, "").unwrap(), root);
        assert_eq!(
            resolve_rel(root, "개인/계획/a.note.json").unwrap(),
            root.join("개인").join("계획").join("a.note.json")
        );
    }

    #[test]
    fn resolve_rel_accepts_a_path_that_a_200_char_title_produces() {
        let d = tempfile::tempdir().unwrap();
        let file = format!("{}.note.json", "가".repeat(200));
        assert!(resolve_rel(d.path(), &file).is_ok(), "제목 한도로 만든 파일은 다시 열 수 있어야 한다");
    }

    #[test]
    fn resolve_rel_rejects_a_missing_root() {
        let d = tempfile::tempdir().unwrap();
        assert!(resolve_rel(&d.path().join("없음"), "a.note.json").is_err());
    }

    #[cfg(windows)]
    fn junction(link: &Path, target: &Path) {
        let ok = std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(link)
            .arg(target)
            .output()
            .unwrap()
            .status
            .success();
        assert!(ok, "junction 만들기 실패");
    }

    #[cfg(windows)]
    #[test]
    fn resolve_rel_rejects_junction_escape_even_for_a_new_file() {
        let outside = tempfile::tempdir().unwrap();
        let d = tempfile::tempdir().unwrap();
        junction(&d.path().join("linked"), outside.path());
        assert!(resolve_rel(d.path(), "linked/new.note.json").is_err(), "아직 없는 파일도 막아야 한다");
        assert!(resolve_rel(d.path(), "linked").is_err());
    }

    #[cfg(windows)]
    #[test]
    fn resolve_rel_rejects_a_junction_to_the_hidden_trash() {
        let d = tempfile::tempdir().unwrap();
        fs::create_dir(d.path().join(".trash")).unwrap();
        junction(&d.path().join("alias"), &d.path().join(".trash"));
        assert!(resolve_rel(d.path(), "alias/x.note.json").is_err());
    }
}
