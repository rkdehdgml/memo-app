//! 트레이 상주: 창 X는 숨기기, 트레이 메뉴는 `열기`·`종료`만. 숨기거나 끝내기 전에 프런트가 저장을 마치게 한다.
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{channel, Sender};
use std::sync::Mutex;
use std::time::Duration;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow, WindowEvent};

/// 저장 완료를 기다리는 최대 시간.
const FLUSH_WAIT: Duration = Duration::from_secs(3);

/// 종료 절차(저장 요청)가 진행 중인지. 진행 중에는 모든 창 닫기를 무시한다.
#[derive(Default)]
pub struct Quitting(AtomicBool);

/// 프런트에 저장을 요청하고 응답을 기다리는 창구.
#[derive(Default)]
pub struct FlushGate {
    next: AtomicU64,
    waiting: Mutex<HashMap<u64, Sender<bool>>>,
}

#[derive(Debug, PartialEq, Clone, Copy)]
pub enum FlushResult {
    /// 모두 저장됐다.
    Saved,
    /// 저장하지 못한 입력이 남았다.
    Failed,
    /// 제때 응답이 없었다.
    Timeout,
}

impl FlushGate {
    /// 요청 번호와 응답 수신기를 만든다.
    fn begin(&self) -> (u64, std::sync::mpsc::Receiver<bool>) {
        let id = self.next.fetch_add(1, Ordering::Relaxed);
        let (tx, rx) = channel();
        self.waiting.lock().unwrap_or_else(|p| p.into_inner()).insert(id, tx);
        (id, rx)
    }

    /// 프런트의 응답. 이미 끝난 요청이면 false.
    pub fn done(&self, id: u64, ok: bool) -> bool {
        let tx = self.waiting.lock().unwrap_or_else(|p| p.into_inner()).remove(&id);
        tx.is_some_and(|t| t.send(ok).is_ok())
    }

    fn finish(&self, id: u64) {
        self.waiting.lock().unwrap_or_else(|p| p.into_inner()).remove(&id);
    }

    #[cfg(test)]
    fn pending(&self) -> usize {
        self.waiting.lock().unwrap().len()
    }
}

/// 저장이 끝나 종료가 확정된 뒤에만 참이 된다. 이때만 창 닫기를 막지 않는다.
#[derive(Default)]
pub struct ExitApproved(AtomicBool);

#[derive(Debug, PartialEq, Eq)]
pub enum CloseAction {
    /// 닫기를 그대로 진행한다(종료가 확정됐다).
    Allow,
    /// 닫기를 막고 아무것도 하지 않는다(저장 응답을 기다리는 중이다).
    Ignore,
    /// 닫기를 막고 트레이로 숨긴다.
    Hide,
    /// 닫기를 막고 저장한 뒤 종료한다.
    Quit,
}

/// 창 닫기 요청을 어떻게 처리할지. 저장 응답을 기다리는 동안의 두 번째 닫기가 창을 닫아 입력을 잃지 않게 한다.
pub fn close_action(approved: bool, quitting: bool, close_to_tray: bool) -> CloseAction {
    if approved {
        CloseAction::Allow
    } else if quitting {
        CloseAction::Ignore
    } else if close_to_tray {
        CloseAction::Hide
    } else {
        CloseAction::Quit
    }
}

/// 프런트가 열린 메모를 모두 저장하도록 요청하고 최대 3초 기다린다.
pub async fn request_flush(app: &AppHandle) -> FlushResult {
    let gate = app.state::<FlushGate>();
    let (id, rx) = gate.begin();
    if app.emit("app:flush", id).is_err() {
        gate.finish(id);
        return FlushResult::Timeout;
    }
    let got = tauri::async_runtime::spawn_blocking(move || rx.recv_timeout(FLUSH_WAIT)).await;
    gate.finish(id);
    match got {
        Ok(Ok(true)) => FlushResult::Saved,
        Ok(Ok(false)) => FlushResult::Failed,
        _ => FlushResult::Timeout,
    }
}

pub fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

/// 저장을 마친 뒤 끝낸다. 저장하지 못한 입력이 남았거나 응답이 없으면 끝내지 않고 창을 보여 알린다(입력을 잃지 않도록).
pub fn quit(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        if app.state::<Quitting>().0.swap(true, Ordering::SeqCst) {
            return; // 이미 종료 중
        }
        // 저장 위치 복사·백업 복원 중이면 끝날 때까지 기다린다(중간에 끝내면 반쪽 복사본이 남는다).
        // 저장 요청보다 먼저 기다리고 바로 놓는다: 저장 명령도 이 잠금을 쓴다.
        let _ = tauri::async_runtime::spawn_blocking(|| drop(crate::commands::MOVING.write())).await;
        match request_flush(&app).await {
            FlushResult::Saved => {
                app.state::<ExitApproved>().0.store(true, Ordering::SeqCst);
                app.exit(0)
            }
            _ => {
                show_main(&app);
                // 알림을 먼저 보내고 "종료 중"을 푼다: 새 종료의 저장 요청보다 늦게 도착해 그 입력 잠금을 풀지 않게 한다.
                let _ = app.emit("app:quit-blocked", ());
                app.state::<Quitting>().0.store(false, Ordering::SeqCst);
            }
        }
    });
}

fn hide_after_flush(window: WebviewWindow) {
    tauri::async_runtime::spawn(async move {
        // 저장에 실패하거나 응답이 없어도 숨긴다: 앱은 트레이에 살아 있어 메모리의 입력이 남고, 다시 열면 이어서 저장한다.
        request_flush(window.app_handle()).await;
        let _ = window.hide();
    });
}

/// 창 이벤트: X를 누르면 숨기고(설정이 켜져 있으면), 꺼져 있으면 저장 후 종료한다.
pub fn on_window_event(window: &tauri::Window, event: &WindowEvent) {
    let WindowEvent::CloseRequested { api, .. } = event else { return };
    let app = window.app_handle();
    let approved = app.state::<ExitApproved>().0.load(Ordering::SeqCst);
    let quitting = app.state::<Quitting>().0.load(Ordering::SeqCst);
    let close_to_tray = app
        .try_state::<crate::commands::AppDir>()
        .map(|d| crate::settings::load(&d.0).close_to_tray)
        .unwrap_or(true);
    let action = close_action(approved, quitting, close_to_tray);
    if action == CloseAction::Allow {
        return;
    }
    api.prevent_close();
    match action {
        CloseAction::Hide => {
            if let Some(w) = app.get_webview_window(window.label()) {
                hide_after_flush(w);
            }
        }
        CloseAction::Quit => quit(app.clone()),
        CloseAction::Allow | CloseAction::Ignore => {}
    }
}

pub fn setup(app: &AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "열기", true, None::<&str>)?;
    let quit_item = MenuItem::with_id(app, "quit", "종료", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &quit_item])?; // 항목은 정확히 2개
    let mut b = TrayIconBuilder::with_id("main")
        .tooltip("노트")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, ev| match ev.id.as_ref() {
            "open" => show_main(app),
            "quit" => quit(app.clone()),
            _ => {}
        })
        .on_tray_icon_event(|tray, ev| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = ev {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        b = b.icon(icon.clone());
    }
    b.build(app)?;
    Ok(())
}

#[tauri::command]
pub fn flush_done(gate: State<FlushGate>, id: u64, ok: bool) {
    gate.done(id, ok);
}

/// 메뉴의 "트레이로 숨기기": 설정과 상관없이 저장을 마친 뒤 숨긴다.
#[tauri::command]
pub fn hide_to_tray(window: WebviewWindow) {
    hide_after_flush(window);
}

#[tauri::command]
pub fn quit_app(app: AppHandle) {
    quit(app);
}

#[tauri::command(async)]
pub fn set_autostart(app: AppHandle, enabled: bool) -> Result<(), String> {
    use tauri_plugin_autostart::ManagerExt;
    let l = app.autolaunch();
    (if enabled { l.enable() } else { l.disable() }).map_err(|e| format!("자동 시작 설정을 바꾸지 못했습니다: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn close_action_never_lets_a_second_close_through_while_saving() {
        use CloseAction::*;
        assert_eq!(close_action(false, true, true), Ignore); // 저장 대기 중 X: 무시
        assert_eq!(close_action(false, true, false), Ignore);
        assert_eq!(close_action(true, true, true), Allow); // 저장이 끝나 종료가 승인된 뒤에만 닫는다
        assert_eq!(close_action(false, false, true), Hide);
        assert_eq!(close_action(false, false, false), Quit);
    }

    #[test]
    fn gate_delivers_the_answer_once_and_ignores_unknown_ids() {
        let g = FlushGate::default();
        let (id, rx) = g.begin();
        assert!(g.done(id, true));
        assert_eq!(rx.recv_timeout(Duration::from_millis(50)), Ok(true));
        assert!(!g.done(id, true)); // 두 번째 응답은 무시
        assert!(!g.done(999, true));
        assert_eq!(g.pending(), 0);
    }

    #[test]
    fn gate_times_out_without_an_answer_and_cleans_up() {
        let g = FlushGate::default();
        let (id, rx) = g.begin();
        assert!(rx.recv_timeout(Duration::from_millis(20)).is_err());
        g.finish(id);
        assert_eq!(g.pending(), 0);
        assert!(!g.done(id, true)); // 늦은 응답은 버려진다
    }

    #[test]
    fn gate_ids_are_unique() {
        let g = FlushGate::default();
        let (a, _ra) = g.begin();
        let (b, _rb) = g.begin();
        assert_ne!(a, b);
    }
}
