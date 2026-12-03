import { invoke } from "@tauri-apps/api/core";

export type ThemeName = "paper" | "ruled" | "grid" | "plain";
export type ModeName = "light" | "dark" | "system";

export interface TreeNode { name: string; path: string; kind: "folder" | "note"; children: TreeNode[] }
export interface NoteFile { version: number; title: string; updatedAt: string; doc: unknown }
export interface TrashItem { id: string; name: string; original: string; deletedAt: string }
export interface SearchHit { path: string; title: string; snippet: string }
export interface BackupItem { id: string; date: string }
export interface Session { open: string[]; active: string | null }
export interface Settings {
  notesDir: string; theme: ThemeName; mode: ModeName; fontSize: number; /** 비면 테마 기본 글꼴, "system", 또는 번들 글꼴 id */ fontFamily?: string; /** 서식 아이콘 줄을 접었는지(없으면 펼침) */ formatBarHidden?: boolean;
  closeToTray: boolean; autostart: boolean; session: Session;
}

/** Rust 명령과 1:1. 오류는 한국어 문장 문자열로 reject된다. */
export const api = {
  listTree: () => invoke<TreeNode[]>("list_tree"),
  readNote: (path: string) => invoke<NoteFile>("read_note", { path }),
  /** `base`는 마지막으로 확인한 디스크 본문. 그 사이 파일이 달라졌으면 저장을 거부한다. */
  writeNote: (path: string, title: string, doc: unknown, base?: unknown) => invoke<void>("write_note", { path, title, doc, base }),
  /** `doc`를 주면 그 본문이 담긴 메모를 한 번에 만든다(실패하면 아무 파일도 남지 않는다). */
  createNote: (parent: string, name: string, doc?: unknown) => invoke<string>("create_note", { parent, name, doc }),
  createFolder: (parent: string, name: string) => invoke<string>("create_folder", { parent, name }),
  renameEntry: (path: string, newName: string) => invoke<string>("rename_entry", { path, newName }),
  trashEntry: (path: string) => invoke<void>("trash_entry", { path }),
  listTrash: () => invoke<TrashItem[]>("list_trash"),
  restoreTrash: (id: string) => invoke<string>("restore_trash", { id }),
  purgeTrash: (id: string) => invoke<void>("purge_trash", { id }),
  searchNotes: (query: string, limit?: number) => invoke<SearchHit[]>("search_notes", { query, limit }),
  listBackups: () => invoke<BackupItem[]>("list_backups"),
  restoreBackup: (id: string) => invoke<void>("restore_backup", { id }),
  exportText: (dest: string, content: string, approved: string | null) => invoke<string | null>("export_text", { dest, content, approved }),
  openNotesDir: () => invoke<void>("open_notes_dir"),
  setAutostart: (enabled: boolean) => invoke<void>("set_autostart", { enabled }),
  hideToTray: () => invoke<void>("hide_to_tray"),
  quitApp: () => invoke<void>("quit_app"),
  storageNotice: () => invoke<string | null>("storage_notice"),
  dismissStorageNotice: (shown: string) => invoke<void>("dismiss_storage_notice", { shown }),
  getSettings: () => invoke<Settings>("get_settings"),
  setSettings: (settings: Settings) => invoke<Settings>("set_settings", { settings }),
  changeNotesDir: (newDir: string) => invoke<Settings>("change_notes_dir", { newDir }),
};

export function errMessage(e: unknown): string {
  if (typeof e === "string") return e;
  if (e instanceof Error) return e.message;
  return "알 수 없는 오류가 발생했습니다";
}
