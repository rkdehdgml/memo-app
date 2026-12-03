use serde::{Serialize, Serializer};
use std::fmt;

/// 저장소 오류. 프런트에는 한국어 문장 그대로 전달한다.
#[derive(Debug, PartialEq)]
pub enum StoreError {
    InvalidName(&'static str),
    InvalidPath(&'static str),
    NotFound,
    Corrupt,
    NewerVersion(u32),
    Io(String),
}

impl fmt::Display for StoreError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidName(why) => write!(f, "이름을 쓸 수 없습니다: {why}"),
            Self::InvalidPath(why) => write!(f, "경로를 쓸 수 없습니다: {why}"),
            Self::NotFound => write!(f, "항목을 찾을 수 없습니다"),
            Self::Corrupt => write!(f, "메모 파일이 비었거나 깨져 있어 읽을 수 없습니다"),
            Self::NewerVersion(v) => write!(f, "더 새로운 버전(v{v})에서 만든 메모라 열 수 없습니다"),
            Self::Io(e) => write!(f, "파일 작업에 실패했습니다: {e}"),
        }
    }
}

impl std::error::Error for StoreError {}

impl From<std::io::Error> for StoreError {
    fn from(e: std::io::Error) -> Self {
        if e.kind() == std::io::ErrorKind::NotFound {
            Self::NotFound
        } else {
            Self::Io(e.to_string())
        }
    }
}

impl Serialize for StoreError {
    fn serialize<S: Serializer>(&self, s: S) -> std::result::Result<S::Ok, S::Error> {
        s.serialize_str(&self.to_string())
    }
}

pub type Result<T> = std::result::Result<T, StoreError>;
