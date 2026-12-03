//! 프런트가 부르는 명령. 이름은 `src/api.ts`의 래퍼와 1:1(snake_case ↔ camelCase).
use crate::error::Result;
use crate::settings::{self, Settings};
use crate::store::{self, NoteFile, TrashItem, TreeNode};
use serde_json::Value;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::State;

/// 지금 쓰는 메모 폴더. 설정에서 바꾸면 갱신된다(Task 3).
pub struct NotesRoot(pub Mutex<PathBuf>);

impl NotesRoot {
    pub fn get(&self) -> PathBuf {
        self.0.lock().unwrap_or_else(|p| p.into_inner()).clone()
    }
    pub fn set(&self, dir: PathBuf) {
        *self.0.lock().unwrap_or_else(|p| p.into_inner()) = dir;
    }
}

/// 저장 위치 변경·복원(쓰기)과 메모 폴더를 바꾸는 명령(읽기)의 순서를 정한다.
pub(crate) static MOVING: std::sync::RwLock<()> = std::sync::RwLock::new(());

#[tauri::command(async)]
pub fn list_tree(root: State<NotesRoot>) -> Result<Vec<TreeNode>> {
    store::list_tree(&root.get())
}

#[tauri::command(async)]
pub fn read_note(root: State<NotesRoot>, path: String) -> Result<NoteFile> {
    store::read_note(&root.get(), &path)
}

#[tauri::command(async)]
pub fn write_note(root: State<NotesRoot>, path: String, title: String, doc: Value, base: Option<Value>) -> Result<()> {
    let _m = MOVING.read().unwrap_or_else(|e| e.into_inner());
    store::write_note_from(&root.get(), &path, &title, doc, base.as_ref())
}

#[tauri::command(async)]
pub fn create_note(root: State<NotesRoot>, parent: String, name: String, doc: Option<Value>) -> Result<String> {
    let _m = MOVING.read().unwrap_or_else(|e| e.into_inner());
    store::create_note_with(&root.get(), &parent, &name, doc)
}

#[tauri::command(async)]
pub fn create_folder(root: State<NotesRoot>, parent: String, name: String) -> Result<String> {
    let _m = MOVING.read().unwrap_or_else(|e| e.into_inner());
    store::create_folder(&root.get(), &parent, &name)
}

#[tauri::command(async)]
pub fn rename_entry(root: State<NotesRoot>, path: String, new_name: String) -> Result<String> {
    let _m = MOVING.read().unwrap_or_else(|e| e.into_inner());
    store::rename_entry(&root.get(), &path, &new_name)
}

#[tauri::command(async)]
pub fn trash_entry(root: State<NotesRoot>, path: String) -> Result<()> {
    let _m = MOVING.read().unwrap_or_else(|e| e.into_inner());
    store::trash_entry(&root.get(), &path)
}

#[tauri::command(async)]
pub fn list_trash(root: State<NotesRoot>) -> Result<Vec<TrashItem>> {
    store::list_trash(&root.get())
}

#[tauri::command(async)]
pub fn restore_trash(root: State<NotesRoot>, id: String) -> Result<String> {
    let _m = MOVING.read().unwrap_or_else(|e| e.into_inner());
    store::restore_trash(&root.get(), &id)
}

#[tauri::command(async)]
pub fn purge_trash(root: State<NotesRoot>, id: String) -> Result<()> {
    let _m = MOVING.read().unwrap_or_else(|e| e.into_inner());
    store::purge_trash(&root.get(), &id)
}

#[tauri::command(async)]
pub fn search_notes(root: State<NotesRoot>, query: String, limit: Option<usize>) -> Result<Vec<crate::search::SearchHit>> {
    crate::search::search_notes(&root.get(), &query, limit.unwrap_or(50).min(200))
}

/// `%APPDATA%\Note`. 설정·백업이 있는 곳.
pub struct AppDir(pub PathBuf);

/// 설정의 저장 위치를 못 열어 기본 위치로 대신 시작했으면 안내문을, 아니면 None.
#[tauri::command(async)]
pub fn storage_notice(app: State<AppDir>, root: State<NotesRoot>) -> Option<String> {
    let dir = root.get();
    let notices: Vec<String> = [settings::fallback_notice(&settings::load(&app.0).notes_dir, &dir), crate::backup::peek_interrupted_restore(&dir)].into_iter().flatten().collect();
    if notices.is_empty() { None } else { Some(notices.join(" ")) }
}

/// 사용자가 시작 안내(저장 위치 대체·복원 중단)를 확인했다. 복원 중단 표식을 지운다.
#[tauri::command(async)]
pub fn dismiss_storage_notice(root: State<NotesRoot>, shown: String) {
    crate::backup::dismiss_restore_notice(&root.get(), &shown);
}

#[tauri::command(async)]
pub fn get_settings(app: State<AppDir>) -> Settings {
    settings::load(&app.0)
}

#[tauri::command(async)]
pub fn set_settings(app: State<AppDir>, settings: Settings) -> Result<Settings> {
    settings::update(&app.0, settings)
}

#[tauri::command(async)]
pub fn change_notes_dir(app: State<AppDir>, root: State<NotesRoot>, new_dir: String) -> Result<Settings> {
    // 복사하는 동안 메모 저장이 끼어들지 못하게 막고, 복사·설정 저장·루트 교체를 한 덩어리로 처리한다.
    let _m = MOVING.write().unwrap_or_else(|e| e.into_inner());
    let _g = store::lock();
    let s = settings::change_notes_dir(&app.0, &root.get(), &new_dir)?;
    root.set(PathBuf::from(&s.notes_dir));
    Ok(s)
}

#[tauri::command(async)]
pub fn list_backups(app: State<AppDir>) -> Result<Vec<crate::backup::BackupItem>> {
    crate::backup::list(&app.0)
}

#[tauri::command(async)]
pub fn restore_backup(app: State<AppDir>, root: State<NotesRoot>, id: String) -> Result<()> {
    let _m = MOVING.write().unwrap_or_else(|e| e.into_inner());
    crate::backup::restore(&app.0, &root.get(), &id)
}

#[tauri::command(async)]
pub fn export_text(dest: String, content: String, approved: Option<String>) -> Result<Option<String>> {
    crate::export::export_text(&dest, &content, approved.as_deref())
}

/// 탐색기로 메모 폴더를 연다. 경로는 화면이 아니라 지금 쓰는 `NotesRoot`에서만 가져온다.
#[tauri::command(async)]
pub fn open_notes_dir(root: State<NotesRoot>) -> Result<()> {
    std::process::Command::new("explorer.exe").arg(root.get()).spawn()?; // explorer는 성공해도 종료 코드가 1이라 기다리지 않는다
    Ok(())
}
