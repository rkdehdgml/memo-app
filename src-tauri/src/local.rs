//! 이 PC의 로컬 디스크인지 판별한다. 네트워크 드라이브(UNC·드라이브 문자로 연결한 공유)는 파일을 열기만 해도 외부 통신이 생길 수 있다.
use std::path::{Component, Path, Prefix};

/// 경로가 놓인 드라이브의 루트(`X:\`)를 UTF-16(널 종료)로. 드라이브 문자가 없으면 None.
fn drive_root(path: &Path) -> Option<Vec<u16>> {
    let Some(Component::Prefix(p)) = path.components().next() else { return None };
    let letter = match p.kind() {
        Prefix::Disk(l) | Prefix::VerbatimDisk(l) => l as char,
        _ => return None,
    };
    Some(format!("{letter}:\\").encode_utf16().chain(std::iter::once(0)).collect())
}

/// UNC 경로이거나 네트워크로 연결한 드라이브면 true. 판별할 수 없는 경로는 false(다른 검사가 막는다).
pub fn is_remote_drive(path: &Path) -> bool {
    remote(path, 0)
}

/// 로컬처럼 보여도 중간의 링크가 네트워크를 가리킬 수 있어, 링크를 따라가기(조회) 전에 대상 문자열을 읽어 본다.
fn remote(path: &Path, depth: u8) -> bool {
    if let Some(Component::Prefix(p)) = path.components().next()
        && matches!(p.kind(), Prefix::UNC(..) | Prefix::VerbatimUNC(..))
    {
        return true;
    }
    if drive_type_is_remote(path) {
        return true;
    }
    // 위에서부터 내려오며 본다: 바깥 링크를 확인하기 전에 그 안쪽을 조회하지 않는다.
    let parts: Vec<&Path> = path.ancestors().collect();
    for p in parts.into_iter().rev() {
        if let Ok(target) = std::fs::read_link(p) {
            let target = if target.is_relative() { p.parent().unwrap_or(p).join(target) } else { target };
            return depth >= 8 || remote(&target, depth + 1) || p != path && path.strip_prefix(p).is_ok_and(|rest| remote(&target.join(rest), depth + 1));
        }
    }
    false
}

#[cfg(windows)]
fn drive_type_is_remote(path: &Path) -> bool {
    use windows_sys::Win32::Storage::FileSystem::GetDriveTypeW;
    const DRIVE_REMOTE: u32 = 4;
    let Some(root) = drive_root(path) else { return false };
    // SAFETY: root는 널로 끝나는 유효한 UTF-16 버퍼이고 호출 동안 살아 있다.
    unsafe { GetDriveTypeW(root.as_ptr()) == DRIVE_REMOTE }
}

#[cfg(not(windows))]
fn drive_type_is_remote(_path: &Path) -> bool {
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unc_paths_are_remote_without_touching_the_network() {
        assert!(is_remote_drive(Path::new(r"\\server\share\notes")));
        assert!(is_remote_drive(Path::new(r"\\?\UNC\server\share\notes")));
    }

    #[test]
    fn local_folders_and_relative_paths_are_not_remote() {
        let d = tempfile::tempdir().unwrap();
        assert!(!is_remote_drive(d.path()));
        assert!(!is_remote_drive(&d.path().canonicalize().unwrap())); // \?\C:\… 형태
        assert!(!is_remote_drive(Path::new("notes")));
    }

    #[test]
    fn a_junction_to_a_local_folder_is_not_remote() {
        let d = tempfile::tempdir().unwrap();
        let (target, link) = (d.path().join("t"), d.path().join("j"));
        std::fs::create_dir(&target).unwrap();
        let ok = std::process::Command::new("cmd").args(["/c", "mklink", "/J"]).arg(&link).arg(&target).output().unwrap().status.success();
        assert!(ok);
        assert!(!is_remote_drive(&link.join("하위")));
    }

    #[test]
    fn drive_root_comes_from_the_letter_only() {
        let w = |p: &str| drive_root(Path::new(p)).map(|v| String::from_utf16_lossy(&v[..v.len() - 1]));
        assert_eq!(w(r"C:\Users\x").as_deref(), Some(r"C:\"));
        assert_eq!(w(r"\\?\D:\a").as_deref(), Some(r"D:\"));
        assert_eq!(w(r"\\srv\share"), None);
        assert_eq!(w("relative"), None);
    }
}
