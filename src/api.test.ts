import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: unknown[]) => invoke(...a) }));
import { api, errMessage, type Settings } from "./api";

beforeEach(() => invoke.mockReset().mockResolvedValue(undefined));

describe("api는 Rust 명령 이름·인자와 1:1이다", () => {
  const cases: Array<[string, () => Promise<unknown>, string, unknown?]> = [
    ["listTree", () => api.listTree(), "list_tree"],
    ["readNote", () => api.readNote("a.note.json"), "read_note", { path: "a.note.json" }],
    ["writeNote", () => api.writeNote("a.note.json", "제목", { type: "doc" }), "write_note", { path: "a.note.json", title: "제목", doc: { type: "doc" } }],
    ["createNote", () => api.createNote("개인", "메모"), "create_note", { parent: "개인", name: "메모" }],
    ["createFolder", () => api.createFolder("", "폴더"), "create_folder", { parent: "", name: "폴더" }],
    ["renameEntry", () => api.renameEntry("a.note.json", "b"), "rename_entry", { path: "a.note.json", newName: "b" }],
    ["trashEntry", () => api.trashEntry("a.note.json"), "trash_entry", { path: "a.note.json" }],
    ["listTrash", () => api.listTrash(), "list_trash"],
    ["purgeTrash", () => api.purgeTrash("1-0"), "purge_trash", { id: "1-0" }],
    ["searchNotes", () => api.searchNotes("가", 10), "search_notes", { query: "가", limit: 10 }],
    ["listBackups", () => api.listBackups(), "list_backups", undefined],
    ["restoreBackup", () => api.restoreBackup("2026-12-01"), "restore_backup", { id: "2026-12-01" }],
    ["exportText", () => api.exportText("C:\a.md", "x", null), "export_text", { dest: "C:\a.md", content: "x", approved: null }],
    ["openNotesDir", () => api.openNotesDir(), "open_notes_dir", undefined],
    ["setAutostart", () => api.setAutostart(true), "set_autostart", { enabled: true }],
    ["hideToTray", () => api.hideToTray(), "hide_to_tray", undefined],
    ["quitApp", () => api.quitApp(), "quit_app", undefined],
    ["restoreTrash", () => api.restoreTrash("1-0"), "restore_trash", { id: "1-0" }],
    ["getSettings", () => api.getSettings(), "get_settings"],
    ["changeNotesDir", () => api.changeNotesDir("D:\메모"), "change_notes_dir", { newDir: "D:\메모" }],
  ];
  it.each(cases)("%s", async (_n, call, cmd, args) => {
    await call();
    if (args === undefined) expect(invoke).toHaveBeenCalledWith(cmd);
    else expect(invoke).toHaveBeenCalledWith(cmd, args);
  });

  it("setSettings는 settings 키로 보낸다", async () => {
    const s: Settings = { notesDir: "x", theme: "paper", mode: "system", fontSize: 17, closeToTray: true, autostart: false, session: { open: [], active: null } };
    await api.setSettings(s);
    expect(invoke).toHaveBeenCalledWith("set_settings", { settings: s });
  });
});

describe("errMessage", () => {
  it("Rust가 보낸 문자열·Error·그 밖의 값을 문장으로 바꾼다", () => {
    expect(errMessage("이름이 비어 있습니다")).toBe("이름이 비어 있습니다");
    expect(errMessage(new Error("x"))).toBe("x");
    expect(errMessage({ a: 1 })).toBe("알 수 없는 오류가 발생했습니다");
  });
});
