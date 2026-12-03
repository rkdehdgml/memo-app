mod backup;
mod commands;
mod error;
mod export;
mod local;
mod nav;
mod paths;
mod safe;
mod search;
mod settings;
mod store;
mod tray;

use commands::{AppDir, NotesRoot};
use std::sync::Mutex;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // 두 번째 실행은 기존 창을 보여 주고 끝난다(반드시 첫 플러그인).
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| tray::show_main(app)))
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, Some(vec!["--hidden"])))
        .plugin(tauri_plugin_dialog::init())
        .manage(tray::Quitting::default())
        .manage(tray::ExitApproved::default())
        .manage(tray::FlushGate::default())
        .on_window_event(tray::on_window_event)
        .setup(|app| {
            let app_dir = paths::app_dir()?;
            std::fs::create_dir_all(&app_dir)?;
            let wanted = std::path::PathBuf::from(settings::load(&app_dir).notes_dir);
            // 저장 위치를 쓸 수 없으면(외장 드라이브 분리 등) 설정은 그대로 두고 이번 실행만 기본 위치를 쓴다.
            let dir = if !local::is_remote_drive(&wanted) && std::fs::create_dir_all(&wanted).is_ok() {
                wanted
            } else {
                eprintln!("저장 위치를 열 수 없어 기본 위치를 씁니다: {}", wanted.display());
                let d = paths::default_notes_dir()?;
                std::fs::create_dir_all(&d)?;
                d
            };
            // 비정상 종료로 남은 임시 파일을 정리한다. 실패해도 시작은 막지 않는다.
            let _ = store::cleanup_tmp(&dir);
            // 창은 설정에서 만들지 않고 여기서 만들어 외부 주소로의 이동을 막는다.
            let cfg = app.config().app.windows.first().cloned().ok_or("창 설정이 없습니다")?;
            tauri::WebviewWindowBuilder::from_config(app, &cfg)?
                .on_navigation(nav::is_local)
                // 부팅 때 자동 시작(`--hidden`)이면 창 없이 트레이에서 시작한다.
                .visible(!std::env::args().any(|a| a == "--hidden"))
                .build()?;
            tray::setup(app.handle())?;
            // 백업 스레드가 상태를 바로 읽으므로 등록을 먼저 한다.
            tauri::Manager::manage(app, AppDir(app_dir));
            tauri::Manager::manage(app, NotesRoot(Mutex::new(dir)));
            backup::schedule(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::storage_notice,
            commands::dismiss_storage_notice,
            commands::list_tree,
            commands::read_note,
            commands::write_note,
            commands::create_note,
            commands::create_folder,
            commands::rename_entry,
            commands::trash_entry,
            commands::list_trash,
            commands::restore_trash,
            commands::purge_trash,
            commands::search_notes,
            commands::get_settings,
            commands::set_settings,
            commands::change_notes_dir,
            commands::export_text,
            commands::open_notes_dir,
            commands::list_backups,
            commands::restore_backup,
            tray::flush_done,
            tray::quit_app,
            tray::hide_to_tray,
            tray::set_autostart,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
