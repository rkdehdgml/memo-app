import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Settings, TreeNode } from "./api";

const h = vi.hoisted(() => ({
  api: {
    getSettings: vi.fn(), listTree: vi.fn(), setSettings: vi.fn(), readNote: vi.fn(), writeNote: vi.fn(),
    changeNotesDir: vi.fn(), restoreBackup: vi.fn(), listBackups: vi.fn(), exportText: vi.fn(),
    setAutostart: vi.fn(), storageNotice: vi.fn(), dismissStorageNotice: vi.fn(), openNotesDir: vi.fn(), hideToTray: vi.fn(), quitApp: vi.fn(),
  },
  open: vi.fn(),
  save: vi.fn(),
}));
const api = h.api;
vi.mock("./api", async (orig) => ({ ...(await orig<typeof import("./api")>()), api: h.api }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: h.open, save: h.save }));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: vi.fn().mockResolvedValue("0.1.0") }));
import App from "./App";
import { getActiveEditor } from "./editor/activeEditor";
import { clearFailed, listFailed, rememberFailed, takeFailed } from "./editor/drafts";

const TREE: TreeNode[] = [{ name: "빠른 메모", path: "빠른 메모.note.json", kind: "note", children: [] }];
const settings: Settings = { notesDir: "C:\\notes", theme: "paper", mode: "light", fontSize: 17, closeToTray: true, autostart: false, session: { open: [], active: null } };
const DOC = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "본문" }] }] };

beforeEach(() => {
  takeFailed("빠른 메모.note.json");
  api.getSettings.mockReset().mockResolvedValue(settings);
  api.listTree.mockReset().mockResolvedValue(TREE);
  api.setSettings.mockReset().mockImplementation(async (s: Settings) => s);
  api.readNote.mockReset().mockResolvedValue({ version: 1, title: "t", updatedAt: "x", doc: DOC });
  api.writeNote.mockReset().mockResolvedValue(undefined);
  api.changeNotesDir.mockReset().mockImplementation(async (d: string) => ({ ...settings, notesDir: d }));
  api.restoreBackup.mockReset().mockResolvedValue(undefined);
  api.listBackups.mockReset().mockResolvedValue([{ id: "2026-12-03", date: "2026-12-03" }]);
  api.exportText.mockReset().mockResolvedValue(null);
  api.storageNotice.mockReset().mockResolvedValue(null);
  api.dismissStorageNotice.mockReset().mockResolvedValue(undefined);
  api.setAutostart.mockReset().mockResolvedValue(undefined);
  api.openNotesDir.mockReset().mockResolvedValue(undefined);
  api.hideToTray.mockReset().mockResolvedValue(undefined);
  api.quitApp.mockReset().mockResolvedValue(undefined);
  h.open.mockReset();
  h.save.mockReset();
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});

const menu = (top: string, item: RegExp) => {
  fireEvent.click(screen.getByRole("menuitem", { name: top }));
  fireEvent.click(screen.getByRole("menuitem", { name: item }));
};
const openNote = async () => {
  fireEvent.click(await screen.findByText("빠른 메모"));
  expect(await screen.findByText("본문")).toBeInTheDocument();
};

describe("설정·내보내기·종료 연결", () => {
  it("저장하지 못한 입력 때문에 작업이 막히면 복구 창이 열린다", async () => {
    h.open.mockResolvedValue("D:\\새 위치");
    rememberFailed("사라진.note.json", DOC);
    render(<App />);
    await screen.findByText("빠른 메모");
    menu("도구", /설정…/);
    fireEvent.click(await screen.findByRole("button", { name: "변경…" }));
    expect(await screen.findByRole("dialog", { name: "저장하지 못한 입력" })).toHaveTextContent("사라진.note.json");
    expect(api.changeNotesDir).not.toHaveBeenCalled();
    for (const p of listFailed()) clearFailed(p);
  });

  it("도구 > 저장하지 못한 입력… 으로 직접 열 수 있다", async () => {
    render(<App />);
    await screen.findByText("빠른 메모");
    menu("도구", /저장하지 못한 입력/);
    expect(await screen.findByRole("dialog", { name: "저장하지 못한 입력" })).toBeInTheDocument();
  });

  it("안내를 닫으면 사라지고, 확인했다고 Rust에 알린다", async () => {
    api.storageNotice.mockResolvedValue("복원이 중간에 멈춘 흔적이 있습니다.");
    render(<App />);
    await screen.findByRole("status", { name: "저장 위치 안내" });
    fireEvent.click(screen.getByRole("button", { name: "안내 닫기" }));
    expect(screen.queryByRole("status", { name: "저장 위치 안내" })).toBeNull();
    expect(api.dismissStorageNotice).toHaveBeenCalledTimes(1);
  });

  it("저장 위치를 못 열어 기본 위치로 시작했으면 안내를 보이고, 아니면 보이지 않는다", async () => {
    render(<App />);
    await screen.findByText("빠른 메모");
    expect(screen.queryByRole("status", { name: "저장 위치 안내" })).toBeNull();
  });

  it("안내문이 있으면 화면에 보인다", async () => {
    api.storageNotice.mockResolvedValue("저장 위치(E:\메모)를 열 수 없어 기본 위치를 임시로 쓰고 있습니다.");
    render(<App />);
    expect(await screen.findByRole("status", { name: "저장 위치 안내" })).toHaveTextContent("E:\메모");
  });

  it("도구 > 설정…이 설정 창을 열고, 저장 위치를 바꾸면 새 위치가 화면과 저장 설정에 반영되고 목록을 다시 읽는다", async () => {
    h.open.mockResolvedValue("D:\\새 위치");
    render(<App />);
    await screen.findByText("빠른 메모");
    menu("도구", /설정…/);
    fireEvent.click(await screen.findByRole("button", { name: "변경…" }));
    await waitFor(() => expect(api.changeNotesDir).toHaveBeenCalledWith("D:\\새 위치"));
    expect(await screen.findByText("D:\\새 위치")).toBeInTheDocument();
    expect(api.setSettings).not.toHaveBeenCalled(); // 위치는 변경 명령이 이미 저장했다
    expect(api.listTree.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it("위치 변경이 끝나기 전에는 두 번째 변경을 시작하지 않는다", async () => {
    h.open.mockResolvedValue("D:/new");
    api.changeNotesDir.mockImplementation(() => new Promise(() => {}));
    render(<App />);
    await screen.findByText("빠른 메모");
    menu("도구", /설정…/);
    fireEvent.click(await screen.findByRole("button", { name: "변경…" }));
    await waitFor(() => expect(api.changeNotesDir).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: "닫기" }));
    menu("도구", /설정…/);
    fireEvent.click(await screen.findByRole("button", { name: "변경…" }));
    expect(await screen.findByText(/이미 저장 위치를 바꾸는 중/)).toBeInTheDocument();
    expect(api.changeNotesDir).toHaveBeenCalledTimes(1);
  });

  it("저장하지 못한 입력이 있으면 저장 위치를 바꾸지 않는다", async () => {
    h.open.mockResolvedValue("D:\\새 위치");
    render(<App />);
    await openNote();
    act(() => { getActiveEditor()!.commands.insertContent("입력"); });
    api.writeNote.mockRejectedValue("디스크 오류");
    menu("도구", /설정…/);
    fireEvent.click(await screen.findByRole("button", { name: "변경…" }));
    expect(await screen.findByRole("alert", {}, { timeout: 5000 })).toHaveTextContent("저장하지 못한 입력이 있어");
    expect(api.changeNotesDir).not.toHaveBeenCalled();
  });

  it("백업 복원은 열린 탭을 모두 닫고 복원한 뒤 목록을 다시 읽는다", async () => {
    render(<App />);
    await openNote();
    menu("도구", /백업에서 복원/);
    fireEvent.click(await screen.findByRole("button", { name: "복원…" }));
    fireEvent.click(screen.getByRole("button", { name: "복원 확인" }));
    await waitFor(() => expect(api.restoreBackup).toHaveBeenCalledWith("2026-12-03"));
    await waitFor(() => expect(screen.queryByRole("tab", { name: "빠른 메모" })).toBeNull());
    expect(api.listTree.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it("자동 시작은 등록에 성공한 뒤에만 설정에 저장하고, 실패하면 저장하지 않는다", async () => {
    render(<App />);
    await screen.findByText("빠른 메모");
    menu("도구", /설정…/);
    fireEvent.click(screen.getByRole("tab", { name: "시작과 트레이" }));
    api.setAutostart.mockRejectedValueOnce("자동 시작 설정을 바꾸지 못했습니다");
    fireEvent.click(screen.getByRole("checkbox", { name: /자동으로 실행/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("바꾸지 못했습니다");
    expect(api.setSettings).not.toHaveBeenCalledWith(expect.objectContaining({ autostart: true }));
    fireEvent.click(screen.getByRole("checkbox", { name: /자동으로 실행/ }));
    await waitFor(() => expect(api.setSettings).toHaveBeenCalledWith(expect.objectContaining({ autostart: true })));
  });

  it("파일 > 마크다운으로 내보내기: 고른 경로로 변환한 내용을 보낸다, 취소하면 보내지 않는다", async () => {
    render(<App />);
    await openNote();
    h.save.mockResolvedValue(null);
    menu("파일", /마크다운으로 내보내기/);
    await waitFor(() => expect(h.save).toHaveBeenCalledTimes(1));
    expect(api.exportText).not.toHaveBeenCalled();
    h.save.mockResolvedValue("C:\\out\\메모.md");
    menu("파일", /마크다운으로 내보내기/);
    await waitFor(() => expect(api.exportText).toHaveBeenCalledWith("C:\\out\\메모.md", "본문\n", null));
    expect(h.save).toHaveBeenLastCalledWith(expect.objectContaining({ defaultPath: "빠른 메모.md" }));
  });

  it("같은 이름의 파일이 있으면 덮어쓰지 않고 한 번 더 확인한 뒤에만 덮어쓴다", async () => {
    render(<App />);
    await openNote();
    h.save.mockResolvedValue("C:/out/a.md");
    api.exportText.mockResolvedValueOnce("s1").mockResolvedValueOnce("s2").mockResolvedValueOnce("s3");
    menu("파일", /마크다운으로 내보내기/);
    await screen.findByRole("alertdialog", { name: "덮어쓰기 확인" });
    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(api.exportText).toHaveBeenCalledTimes(1);
    menu("파일", /마크다운으로 내보내기/);
    await screen.findByRole("alertdialog", { name: "덮어쓰기 확인" });
    fireEvent.click(screen.getByRole("button", { name: "덮어쓰기" }));
    await waitFor(() => expect(api.exportText).toHaveBeenLastCalledWith("C:/out/a.md", "본문\n", "s2"));
    // 확인하는 사이 파일이 바뀌었으면(다시 s3) 확인창을 다시 띄운다
    expect(await screen.findByRole("alertdialog", { name: "덮어쓰기 확인" })).toBeInTheDocument();
  });

  it("열린 메모가 없으면 내보내기는 비활성이다", async () => {
    render(<App />);
    await screen.findByText("빠른 메모");
    fireEvent.click(screen.getByRole("menuitem", { name: "파일" }));
    expect(screen.getByRole("menuitem", { name: /마크다운으로 내보내기/ })).toBeDisabled();
  });

  it("트레이로 숨기기·종료·저장 위치 열기 메뉴가 각 명령을 부른다", async () => {
    render(<App />);
    await screen.findByText("빠른 메모");
    menu("파일", /트레이로 숨기기/);
    expect(api.hideToTray).toHaveBeenCalled();
    menu("파일", /^종료/);
    expect(api.quitApp).toHaveBeenCalled();
    menu("도구", /저장 위치 열기/);
    expect(api.openNotesDir).toHaveBeenCalled();
  });
});
