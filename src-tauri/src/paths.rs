use std::path::PathBuf;

/// `%APPDATA%\Note`. APPDATA가 없으면 임시 폴더로 몰래 대신하지 않고 오류로 알린다.
pub fn app_dir() -> Result<PathBuf, String> {
    std::env::var_os("APPDATA")
        .map(|a| PathBuf::from(a).join("Note"))
        .ok_or_else(|| "APPDATA 환경 변수를 찾을 수 없어 저장 위치를 정할 수 없습니다".to_string())
}

pub fn default_notes_dir() -> Result<PathBuf, String> {
    app_dir().map(|d| d.join("notes"))
}
