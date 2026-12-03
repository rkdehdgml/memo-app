import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Settings, TreeNode } from "./api";

const api = vi.hoisted(() => ({
  getSettings: vi.fn(), listTree: vi.fn(), setSettings: vi.fn(), readNote: vi.fn(), writeNote: vi.fn(),
  createNote: vi.fn(), createFolder: vi.fn(), renameEntry: vi.fn(), trashEntry: vi.fn(),
}));
vi.mock("./api", async (orig) => ({ ...(await orig<typeof import("./api")>()), api }));
import App from "./App";
import { getActiveEditor } from "./editor/activeEditor";
import { takeFailed } from "./editor/drafts";

const note = (path: string, name: string): TreeNode => ({ name, path, kind: "note", children: [] });
const TREE: TreeNode[] = [
  { name: "개인", path: "개인", kind: "folder", children: [note("개인/a.note.json", "a")] },
  note("빠른 메모.note.json", "빠른 메모"),
];
const settings = (open: string[] = [], active: string | null = null): Settings => ({
  notesDir: "C:\\notes", theme: "paper", mode: "light", fontSize: 17, closeToTray: true, autostart: false, session: { open, active },
});
const DOC = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "본문" }] }] };

beforeEach(() => {
  takeFailed("개인/a.note.json"); // 앞 테스트에서 저장 실패로 남은 초안이 다음 테스트로 넘어가지 않게 비운다
  api.getSettings.mockReset().mockResolvedValue(settings());
  api.listTree.mockReset().mockResolvedValue(TREE);
  api.setSettings.mockReset().mockImplementation(async (s: Settings) => s);
  api.readNote.mockReset().mockResolvedValue({ version: 1, title: "t", updatedAt: "x", doc: DOC });
  api.writeNote.mockReset().mockResolvedValue(undefined);
  api.createNote.mockReset().mockResolvedValue("새 메모.note.json");
  api.createFolder.mockReset().mockResolvedValue("새 폴더");
  api.renameEntry.mockReset().mockResolvedValue("개인/b.note.json");
  api.trashEntry.mockReset().mockResolvedValue(undefined);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});

const sessionCalls = () => api.setSettings.mock.calls.map((c) => (c[0] as Settings).session);
const typeName = (label: string, name: string) => {
  const input = screen.getByRole("textbox", { name: label });
  fireEvent.change(input, { target: { value: name } });
  fireEvent.keyDown(input, { key: "Enter" });
};

describe("새 메모·새 폴더", () => {
  it("새 메모: 이름을 입력하면 만들고 목록을 다시 읽고 탭으로 연다", async () => {
    render(<App />);
    await screen.findByText("빠른 메모");
    fireEvent.click(screen.getByRole("button", { name: "새 메모" }));
    typeName("새 메모 이름", "회의록");
    await waitFor(() => expect(api.createNote).toHaveBeenCalledWith("", "회의록"));
    expect(await screen.findByRole("tab", { name: "새 메모" })).toHaveAttribute("aria-selected", "true");
    expect(api.listTree).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("textbox", { name: "새 메모 이름" })).toBeNull();
  });

  it("서버 오류는 입력창 아래에 그대로 보이고 입력창과 목록은 유지된다", async () => {
    api.createNote.mockRejectedValue("같은 이름이 이미 있습니다");
    render(<App />);
    await screen.findByText("빠른 메모");
    fireEvent.click(screen.getByRole("button", { name: "새 메모" }));
    typeName("새 메모 이름", "x");
    expect(await screen.findByRole("alert")).toHaveTextContent("같은 이름이 이미 있습니다");
    expect(screen.getByRole("textbox", { name: "새 메모 이름" })).toBeInTheDocument();
    expect(screen.queryByRole("tab")).toBeNull();
  });

  it("선택한 폴더 안에 새 폴더를 만든다", async () => {
    render(<App />);
    fireEvent.click(await screen.findByText("개인"));
    fireEvent.click(screen.getByRole("button", { name: "새 폴더" }));
    typeName("새 폴더 이름", "계획");
    await waitFor(() => expect(api.createFolder).toHaveBeenCalledWith("개인", "계획"));
  });

  it("폴더를 누르지 않았거나 빈 곳을 눌러 선택을 풀면 새 폴더는 최상위에 만든다", async () => {
    render(<App />);
    fireEvent.click(await screen.findByText("개인"));
    expect(screen.getByRole("treeitem", { name: /개인/ })).toHaveClass("target");
    fireEvent.click(screen.getByRole("tree", { name: "메모 목록" })); // 빈 곳(목록 자체)
    expect(screen.getByRole("treeitem", { name: /개인/ })).not.toHaveClass("target");
    fireEvent.click(screen.getByRole("button", { name: "새 폴더" }));
    typeName("새 폴더 이름", "최상위폴더");
    await waitFor(() => expect(api.createFolder).toHaveBeenCalledWith("", "최상위폴더"));
  });

  it("빈 곳 우클릭 메뉴로 최상위에 새 폴더·새 메모를 만들고, 폴더 우클릭은 그 폴더 안에 만든다", async () => {
    render(<App />);
    await screen.findByText("개인");
    fireEvent.click(screen.getByText("개인")); // 선택돼 있어도 빈 곳 우클릭은 최상위
    fireEvent.contextMenu(screen.getByRole("tree", { name: "메모 목록" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "새 폴더 (최상위)" }));
    typeName("새 폴더 이름", "A");
    await waitFor(() => expect(api.createFolder).toHaveBeenCalledWith("", "A"));
    fireEvent.contextMenu(screen.getByText("개인"));
    fireEvent.click(await screen.findByRole("menuitem", { name: "새 폴더" }));
    typeName("새 폴더 이름", "B");
    await waitFor(() => expect(api.createFolder).toHaveBeenCalledWith("개인", "B"));
  });

  it("Ctrl+N으로도 새 메모 입력이 시작된다", async () => {
    render(<App />);
    await screen.findByText("빠른 메모");
    fireEvent.keyDown(document, { key: "n", ctrlKey: true });
    expect(await screen.findByRole("textbox", { name: "새 메모 이름" })).toBeInTheDocument();
  });

  it("Escape로 취소하면 아무것도 만들지 않는다", async () => {
    render(<App />);
    await screen.findByText("빠른 메모");
    fireEvent.click(screen.getByRole("button", { name: "새 폴더" }));
    fireEvent.keyDown(screen.getByRole("textbox", { name: "새 폴더 이름" }), { key: "Escape" });
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(api.createFolder).not.toHaveBeenCalled();
  });
});

describe("이름 바꾸기·삭제", () => {
  const openA = async () => {
    render(<App />);
    fireEvent.click(await screen.findByText("개인"));
    fireEvent.click(screen.getByText("a"));
    expect(await screen.findByText("본문")).toBeInTheDocument();
  };
  const menu = (row: string, item: string) => {
    fireEvent.contextMenu(screen.getByRole("treeitem", { name: row }));
    fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: item }));
  };

  it("이름을 바꾸면 열려 있는 탭 경로가 따라가고 목록을 다시 읽는다", async () => {
    await openA();
    menu("a", "이름 바꾸기");
    typeName("이름 바꾸기", "b");
    await waitFor(() => expect(api.renameEntry).toHaveBeenCalledWith("개인/a.note.json", "b"));
    expect(await screen.findByRole("tab", { name: "b" })).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByRole("tab", { name: "a" })).toBeNull();
    await waitFor(() => expect(api.readNote).toHaveBeenLastCalledWith("개인/b.note.json"));
  });

  it("이름 바꾸기가 거절되면 오류를 보이고 탭은 그대로다", async () => {
    api.renameEntry.mockRejectedValue("같은 이름이 이미 있습니다");
    await openA();
    menu("a", "이름 바꾸기");
    typeName("이름 바꾸기", "빠른 메모");
    expect(await screen.findByRole("alert")).toHaveTextContent("같은 이름이 이미 있습니다");
    expect(screen.getByRole("tab", { name: "a" })).toBeInTheDocument();
  });

  it("삭제는 저장 안 된 입력을 먼저 저장한 뒤 휴지통으로 보내고 탭을 닫는다", async () => {
    await openA();
    act(() => { getActiveEditor()!.commands.insertContent("마지막 입력"); });
    menu("a", "휴지통으로 삭제");
    await waitFor(() => expect(api.trashEntry).toHaveBeenCalledWith("개인/a.note.json"));
    expect(api.writeNote).toHaveBeenCalledTimes(1);
    expect(api.writeNote.mock.invocationCallOrder[0]).toBeLessThan(api.trashEntry.mock.invocationCallOrder[0]);
    await waitFor(() => expect(screen.queryByRole("tab")).toBeNull());
  });

  it("폴더를 지우면 그 안의 탭이 모두 닫힌다", async () => {
    await openA();
    menu("개인", "휴지통으로 삭제");
    await waitFor(() => expect(api.trashEntry).toHaveBeenCalledWith("개인"));
    await waitFor(() => expect(screen.queryByRole("tab")).toBeNull());
  });

  it("저장하지 못한 입력이 남아 있으면 삭제하지 않고 중단을 알린다", async () => {
    await openA();
    act(() => { getActiveEditor()!.commands.insertContent("마지막 입력"); });
    api.writeNote.mockRejectedValue("디스크 오류");
    menu("a", "휴지통으로 삭제");
    expect(await screen.findByRole("alert")).toHaveTextContent("저장하지 못한 입력이 있어");
    expect(api.trashEntry).not.toHaveBeenCalled();
    expect(screen.getByRole("tab", { name: "a" })).toBeInTheDocument();
  });

  it("저장하지 못한 입력이 남아 있으면 이름도 바꾸지 않는다", async () => {
    await openA();
    act(() => { getActiveEditor()!.commands.insertContent("마지막 입력"); });
    api.writeNote.mockRejectedValue("디스크 오류");
    menu("a", "이름 바꾸기");
    typeName("이름 바꾸기", "b");
    expect(await screen.findByRole("alert")).toHaveTextContent("저장하지 못한 입력이 있어");
    expect(api.renameEntry).not.toHaveBeenCalled();
  });

  it("삭제가 실패하면 오류 띠를 보이고 탭은 그대로 둔다", async () => {
    api.trashEntry.mockRejectedValue("휴지통으로 옮기지 못했습니다");
    await openA();
    menu("a", "휴지통으로 삭제");
    expect(await screen.findByRole("alert")).toHaveTextContent("휴지통으로 옮기지 못했습니다");
    expect(screen.getByRole("tab", { name: "a" })).toBeInTheDocument();
  });
});

describe("세션 복원", () => {
  it("저장된 탭 중 지금도 있는 메모만 복원하고 활성 탭을 되살린다", async () => {
    api.getSettings.mockResolvedValue(settings(["빠른 메모.note.json", "없음.note.json", "개인/a.note.json"], "없음.note.json"));
    render(<App />);
    expect(await screen.findByRole("tab", { name: "a" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "빠른 메모" })).toBeInTheDocument();
    expect(screen.getAllByRole("tab")).toHaveLength(2);
  });

  it("탭이 바뀌면 잠시 뒤 세션을 저장하고, 복원 직후 같은 값을 다시 쓰지는 않는다", async () => {
    api.getSettings.mockResolvedValue(settings(["빠른 메모.note.json"], "빠른 메모.note.json"));
    render(<App />);
    await screen.findByRole("tab", { name: "빠른 메모" });
    await new Promise((r) => setTimeout(r, 700));
    expect(api.setSettings).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("개인"));
    fireEvent.click(screen.getByText("a"));
    await waitFor(() => expect(sessionCalls().slice(-1)[0]).toEqual({ open: ["빠른 메모.note.json", "개인/a.note.json"], active: "개인/a.note.json" }), { timeout: 3000 });
  });

  it("목록을 못 읽었으면 저장된 세션을 덮어쓰지 않는다", async () => {
    api.getSettings.mockResolvedValue(settings(["빠른 메모.note.json"], "빠른 메모.note.json"));
    api.listTree.mockRejectedValue("저장 폴더를 찾을 수 없습니다");
    render(<App />);
    await screen.findByRole("alert");
    await new Promise((r) => setTimeout(r, 800));
    expect(api.setSettings).not.toHaveBeenCalled();
  });

  it("테마를 바꿔도 현재 탭 상태가 설정에 같이 저장된다(오래된 세션으로 덮지 않는다)", async () => {
    api.getSettings.mockResolvedValue(settings(["빠른 메모.note.json"], "빠른 메모.note.json"));
    render(<App />);
    await screen.findByRole("tab", { name: "빠른 메모" });
    fireEvent.click(screen.getByText("개인"));
    fireEvent.click(screen.getByText("a"));
    fireEvent.click(screen.getByRole("menuitem", { name: "보기" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /테마: 줄노트/ }));
    await waitFor(() => expect(api.setSettings).toHaveBeenCalledWith(expect.objectContaining({ theme: "ruled" })));
    await waitFor(() => expect(sessionCalls().slice(-1)[0]?.open).toEqual(["빠른 메모.note.json", "개인/a.note.json"]), { timeout: 3000 });
    const last = api.setSettings.mock.calls.slice(-1)[0][0] as Settings;
    expect(last.theme).toBe("ruled");
  });
});
