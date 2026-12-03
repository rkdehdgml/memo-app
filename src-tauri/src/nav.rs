//! 창 이동 제한: 앱 화면 밖(외부 사이트)으로는 이동하지 못한다. CSP는 최상위 이동을 막지 못한다.
use tauri::Url;

/// 앱이 직접 서비스하는 주소만 true. 개발 서버(localhost)는 디버그 빌드에서만 허용한다.
pub fn is_local(url: &Url) -> bool {
    match url.scheme() {
        "tauri" => true,
        "http" | "https" => {
            let host = url.host_str();
            host == Some("tauri.localhost") || (cfg!(debug_assertions) && matches!(host, Some("localhost" | "127.0.0.1")))
        }
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn u(s: &str) -> Url {
        Url::parse(s).unwrap()
    }

    #[test]
    fn app_origins_are_local() {
        assert!(is_local(&u("tauri://localhost/index.html")));
        assert!(is_local(&u("http://tauri.localhost/")));
        assert!(is_local(&u("https://tauri.localhost/x")));
    }

    #[test]
    fn external_and_tricky_origins_are_blocked() {
        for bad in [
            "https://example.invalid/",
            "http://tauri.localhost.evil.com/",
            "http://evil.com/tauri.localhost",
            "http://tauri.localhost@evil.com/",
            "file:///C:/Windows/win.ini",
            "data:text/html,<b>x</b>",
            "javascript:alert(1)",
            "ftp://tauri.localhost/",
        ] {
            assert!(!is_local(&u(bad)), "{bad} 는 막아야 한다");
        }
    }
}
