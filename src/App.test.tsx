import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Settings, TreeNode } from "./api";

const settings: Settings = {
  notesDir: "C:\\notes", theme: "paper", mode: "light", fontSize: 17,
  closeToTray: true, autostart: false, session: { open: [], active: null },
};
const tree: TreeNode[] = [
  { name: "개인", path: "개인", kind: "folder", children: [{ name: "a", path: "개인/a.note.json", kind: "note", children: [] }] },
  { name: "빠른 메모", path: "빠른 메모.note.json", kind: "note", children: [] },
];

const api = vi.hoisted(() => ({
  getSettings: vi.fn(),
  listTree: vi.fn(),
  setSettings: vi.fn(),
  readNote: vi.fn(),
  writeNote: vi.fn(),
  searchNotes: vi.fn(),
  listTrash: vi.fn(),
}));
vi.mock("./api", async (orig) => ({ ...(await orig<typeof import("./api")>()), api }));
import App from "./App";
import { getActiveEditor } from "./editor/activeEditor";

beforeEach(() => {
  api.getSettings.mockReset().mockResolvedValue(settings);
  api.listTree.mockReset().mockResolvedValue(tree);
  api.setSettings.mockReset().mockImplementation(async (s: Settings) => s);
  api.readNote.mockReset().mockResolvedValue({
    version: 1, title: "t", updatedAt: "x",
    doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "본문" }] }] },
  });
  api.writeNote.mockReset().mockResolvedValue(undefined);
  api.searchNotes.mockReset().mockResolvedValue([{ path: "개인/a.note.json", title: "a", snippet: "…찾은 글…" }]);
  api.listTrash.mockReset().mockResolvedValue([]);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});

describe("App 뼈대", () => {
  it("메뉴·트리·상태줄을 그리고 테마를 html에 적용한다", async () => {
    render(<App />);
    expect(await screen.findByText("빠른 메모")).toBeInTheDocument();
    expect(screen.getByRole("menubar")).toBeInTheDocument();
    expect(screen.getByText(/이 PC에만 저장됨/)).toBeInTheDocument();
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe("paper"));
  });

  it("트리에서 메모를 열면 탭이 생기고, 같은 메모를 다시 눌러도 탭은 하나", async () => {
    render(<App />);
    fireEvent.click(await screen.findByText("빠른 메모"));
    fireEvent.click(screen.getByRole("treeitem", { name: "빠른 메모" }));
    expect(screen.getAllByRole("tab")).toHaveLength(1);
    expect(screen.getByRole("tab", { name: "빠른 메모" })).toHaveAttribute("aria-selected", "true");
  });

  it("폴더를 펼쳐 안의 메모를 열 수 있고, 탭을 닫으면 빈 화면 안내가 나온다", async () => {
    render(<App />);
    fireEvent.click(await screen.findByText("개인"));
    fireEvent.click(screen.getByText("a"));
    expect(screen.getByRole("tab", { name: "a" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "a 닫기" }));
    expect(screen.queryByRole("tab")).toBeNull();
    expect(screen.getByText(/왼쪽에서 메모를 고르/)).toBeInTheDocument();
  });

  it("메모를 열면 본문이 보이고, 서식 메뉴의 굵게가 선택 영역에 적용되며 곧 저장된다", async () => {
    render(<App />);
    fireEvent.click(await screen.findByText("빠른 메모"));
    expect(await screen.findByText("본문")).toBeInTheDocument();
    expect(await screen.findByText("저장됨")).toBeInTheDocument();
    const ed = getActiveEditor()!;
    act(() => { ed.commands.selectAll(); });
    fireEvent.click(screen.getByRole("menuitem", { name: "서식" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /굵게/ }));
    expect(ed.getJSON().content?.[0].content?.[0].marks?.map((m) => m.type)).toEqual(["bold"]);
    await waitFor(() => expect(api.writeNote).toHaveBeenCalledTimes(1), { timeout: 3000 });
  });

  it("열린 메모가 없으면 서식 메뉴 항목은 비활성이다", async () => {
    render(<App />);
    await screen.findByText("빠른 메모");
    fireEvent.click(screen.getByRole("menuitem", { name: "서식" }));
    expect(screen.getByRole("menuitem", { name: /굵게/ })).toBeDisabled();
  });

  it("보기 메뉴로 테마를 바꾸면 저장하고 화면에 적용한다", async () => {
    render(<App />);
    await screen.findByText("빠른 메모");
    fireEvent.click(screen.getByRole("menuitem", { name: "보기" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /테마: 줄노트/ }));
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe("ruled"));
    expect(api.setSettings).toHaveBeenCalledWith(expect.objectContaining({ theme: "ruled" }));
  });

  it("글자 크기는 10~40 범위를 넘지 않는다", async () => {
    api.getSettings.mockResolvedValue({ ...settings, fontSize: 40 });
    render(<App />);
    await screen.findByText("빠른 메모");
    fireEvent.click(screen.getByRole("menuitem", { name: "보기" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /글자 크게/ }));
    await waitFor(() => expect(api.setSettings).toHaveBeenCalledWith(expect.objectContaining({ fontSize: 40 })));
  });

  it("저장이 끝나기 전에 글자 크게를 두 번 눌러도 둘 다 반영된다(17→19)", async () => {
    api.setSettings.mockImplementation((s: Settings) => new Promise<Settings>((r) => setTimeout(() => r(s), 40)));
    render(<App />);
    await screen.findByText("빠른 메모");
    for (let i = 0; i < 2; i++) {
      fireEvent.click(screen.getByRole("menuitem", { name: "보기" }));
      fireEvent.click(screen.getByRole("menuitem", { name: /글자 크게/ }));
    }
    await waitFor(() => expect(api.setSettings).toHaveBeenLastCalledWith(expect.objectContaining({ fontSize: 19 })));
  });

  it("Ctrl+Shift+F로 검색 창을 열고, 결과를 누르면 그 메모가 탭으로 열린다", async () => {
    render(<App />);
    await screen.findByText("빠른 메모");
    fireEvent.keyDown(document, { key: "F", ctrlKey: true, shiftKey: true });
    fireEvent.change(await screen.findByRole("textbox", { name: "검색어" }), { target: { value: "찾" } });
    fireEvent.click(await screen.findByRole("button", { name: /찾은 글/ }, { timeout: 2000 }));
    expect(await screen.findByRole("tab", { name: "a" })).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("treeitem", { name: "a" })).toBeInTheDocument(); // 폴더가 펼쳐져 트리에 보인다
  });

  it("도구 메뉴의 휴지통으로 휴지통 창을 연다", async () => {
    render(<App />);
    await screen.findByText("빠른 메모");
    fireEvent.click(screen.getByRole("menuitem", { name: "도구" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /휴지통/ }));
    expect(await screen.findByRole("dialog", { name: "휴지통" })).toBeInTheDocument();
    expect(await screen.findByText("휴지통이 비어 있습니다.")).toBeInTheDocument();
  });

  it("트리를 불러오지 못하면 오류를 알리고 앱은 계속 쓸 수 있다", async () => {
    api.listTree.mockRejectedValue("저장 폴더를 찾을 수 없습니다");
    render(<App />);
    expect(await screen.findByRole("alert")).toHaveTextContent("저장 폴더를 찾을 수 없습니다");
    expect(screen.getByRole("menubar")).toBeInTheDocument();
  });

  it("설정 저장이 실패하면 화면 값은 바뀌지 않고 오류를 알린다", async () => {
    api.setSettings.mockRejectedValue("저장하지 못했습니다");
    render(<App />);
    await screen.findByText("빠른 메모");
    fireEvent.click(screen.getByRole("menuitem", { name: "보기" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /테마: 모눈 방안지/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("저장하지 못했습니다");
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe("paper"));
  });
});
