import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Settings, TreeNode } from "./api";

const h = vi.hoisted(() => ({
  api: {
    getSettings: vi.fn(), listTree: vi.fn(), setSettings: vi.fn(), readNote: vi.fn(), writeNote: vi.fn(),
    hideToTray: vi.fn(), quitApp: vi.fn(),
  },
}));
const api = h.api;
vi.mock("./api", async (orig) => ({ ...(await orig<typeof import("./api")>()), api: h.api }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn(), save: vi.fn() }));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: vi.fn().mockResolvedValue("0.1.0") }));
import App from "./App";
import { getActiveEditor } from "./editor/activeEditor";
import { takeFailed } from "./editor/drafts";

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
const json = () => JSON.stringify(getActiveEditor()!.getJSON());
const count = (type: string) => (json().match(new RegExp(`"type":"${type}"`, "g")) ?? []).length;

describe("정렬 확장", () => {
  it("가운데 정렬한 문단이 문서에 저장된다", async () => {
    const { buildExtensions } = await import("./editor/extensions");
    const { Editor } = await import("@tiptap/core");
    const ed = new Editor({ extensions: buildExtensions(), content: "<p>가</p>" });
    ed.chain().selectAll().setTextAlign("center").run();
    expect(JSON.stringify(ed.getJSON())).toContain('"textAlign":"center"');
    ed.destroy();
  });
});

describe("서식 > 링크", () => {
  it("글자를 고르고 주소를 넣으면 그 글자에 링크가 걸린다", async () => {
    render(<App />);
    await openNote();
    act(() => { getActiveEditor()!.commands.selectAll(); });
    menu("서식", /링크/);
    fireEvent.change(await screen.findByLabelText("주소"), { target: { value: "https://example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "적용" }));
    await waitFor(() => expect(json()).toContain('"href":"https://example.com"'));
    expect(screen.queryByRole("dialog", { name: "링크" })).toBeNull();
  });

  it("Ctrl+K로도 링크 창이 열린다", async () => {
    render(<App />);
    await openNote();
    fireEvent.keyDown(document, { key: "k", ctrlKey: true });
    expect(await screen.findByRole("dialog", { name: "링크" })).toBeInTheDocument();
  });

  it("링크 창이 열려 있는 동안에는 전역 단축키(Ctrl+N)가 배경에서 동작하지 않는다", async () => {
    render(<App />);
    await openNote();
    fireEvent.keyDown(document, { key: "k", ctrlKey: true });
    await screen.findByRole("dialog", { name: "링크" });
    fireEvent.keyDown(document, { key: "n", ctrlKey: true });
    expect(screen.queryByRole("textbox", { name: "새 메모 이름" })).toBeNull();
  });

  it("링크 창 안에서 Tab·Shift+Tab은 창 밖으로 나가지 않고 순환한다", async () => {
    render(<App />);
    await openNote();
    fireEvent.keyDown(document, { key: "k", ctrlKey: true });
    const dialog = await screen.findByRole("dialog", { name: "링크" });
    const input = screen.getByLabelText("주소");
    const apply = screen.getByRole("button", { name: "적용" });
    apply.focus();
    fireEvent.keyDown(apply, { key: "Tab" });
    expect(document.activeElement).toBe(input);
    fireEvent.keyDown(input, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(apply);
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it("안전하지 않은 주소(javascript:)는 거절하고 링크를 걸지 않는다", async () => {
    render(<App />);
    await openNote();
    act(() => { getActiveEditor()!.commands.selectAll(); });
    menu("서식", /링크/);
    fireEvent.change(await screen.findByLabelText("주소"), { target: { value: "javascript:alert(1)" } });
    fireEvent.click(screen.getByRole("button", { name: "적용" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("http://");
    expect(json()).not.toContain("javascript");
  });

  it("글자를 고르지 않았으면 주소 자체를 링크 글자로 넣는다", async () => {
    render(<App />);
    await openNote();
    act(() => { getActiveEditor()!.commands.setTextSelection(1); });
    menu("서식", /링크/);
    fireEvent.change(await screen.findByLabelText("주소"), { target: { value: "mailto:a@b.kr" } });
    fireEvent.click(screen.getByRole("button", { name: "적용" }));
    await waitFor(() => expect(json()).toContain('"href":"mailto:a@b.kr"'));
  });

  it("이미 링크인 글자에서 열면 주소가 채워져 있고 링크 제거가 된다, Esc는 닫기만 한다", async () => {
    render(<App />);
    await openNote();
    act(() => { getActiveEditor()!.chain().selectAll().setLink({ href: "https://a.kr" }).run(); });
    menu("서식", /링크/);
    expect(await screen.findByLabelText("주소")).toHaveValue("https://a.kr");
    fireEvent.click(screen.getByRole("button", { name: "링크 제거" }));
    await waitFor(() => expect(json()).not.toContain("https://a.kr"));
    menu("서식", /링크/);
    fireEvent.keyDown(await screen.findByRole("dialog", { name: "링크" }), { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "링크" })).toBeNull();
  });
});

describe("정렬 확장", () => {
  it("가운데 정렬한 문단이 문서에 저장된다", async () => {
    const { buildExtensions } = await import("./editor/extensions");
    const { Editor } = await import("@tiptap/core");
    const ed = new Editor({ extensions: buildExtensions(), content: "<p>가</p>" });
    ed.chain().selectAll().setTextAlign("center").run();
    expect(JSON.stringify(ed.getJSON())).toContain('"textAlign":"center"');
    ed.destroy();
  });
});

describe("서식 > 표 편집", () => {
  const rows = () => count("tableRow");
  const cols = () => count("tableHeader") + count("tableCell");

  it("행·열 추가와 삭제, 표 삭제가 동작한다", async () => {
    render(<App />);
    await openNote();
    menu("서식", /표 삽입/);
    await waitFor(() => expect(rows()).toBe(3));
    expect(cols()).toBe(9);
    menu("서식", /행 추가/);
    await waitFor(() => expect(rows()).toBe(4));
    menu("서식", /열 추가/);
    await waitFor(() => expect(cols()).toBe(16));
    menu("서식", /행 삭제/);
    await waitFor(() => expect(rows()).toBe(3));
    menu("서식", /열 삭제/);
    await waitFor(() => expect(cols()).toBe(9));
    menu("서식", /표 삭제/);
    await waitFor(() => expect(count("table")).toBe(0));
  });

  it("표 밖에서는 표 편집 메뉴가 아무것도 바꾸지 않는다", async () => {
    render(<App />);
    await openNote();
    const before = json();
    menu("서식", /행 추가/);
    menu("서식", /표 삭제/);
    expect(json()).toBe(before);
  });

  it("서식 줄은 메모가 열려 있을 때만 보이고, 접기·펴기가 설정에 저장된다", async () => {
    render(<App />);
    await screen.findByText("빠른 메모");
    expect(screen.queryByRole("toolbar", { name: "서식" })).toBeNull();
    await openNote();
    expect(await screen.findByRole("toolbar", { name: "서식" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "서식 줄 접기" }));
    await waitFor(() => expect(api.setSettings).toHaveBeenLastCalledWith(expect.objectContaining({ formatBarHidden: true })));
    expect(await screen.findByRole("button", { name: "서식 줄 펼치기" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "서식 줄 펼치기" }));
    await waitFor(() => expect(api.setSettings).toHaveBeenLastCalledWith(expect.objectContaining({ formatBarHidden: false })));
  });

  it("Ctrl+휠로 글자 크기가 1단계씩 바뀌고(14~22), Ctrl 없는 휠과 터치패드의 작은 움직임은 무시한다", async () => {
    render(<App />);
    await screen.findByText("빠른 메모");
    const last = () => { const c = api.setSettings.mock.calls; return (c[c.length - 1]?.[0] as { fontSize: number } | undefined)?.fontSize; };
    const wheel = (deltaY: number, ctrlKey: boolean) => {
      const e = new WheelEvent("wheel", { deltaY, ctrlKey, cancelable: true, bubbles: true });
      act(() => { window.dispatchEvent(e); });
      return e;
    };
    expect(wheel(-100, false).defaultPrevented).toBe(false);
    expect(api.setSettings).not.toHaveBeenCalled();
    expect(wheel(-100, true).defaultPrevented).toBe(true); // 기본 확대는 막는다
    await waitFor(() => expect(last()).toBe(18));
    wheel(100, true);
    await waitFor(() => expect(last()).toBe(17));
    const calls = api.setSettings.mock.calls.length;
    wheel(30, true); // 터치패드의 작은 움직임: 모일 때까지 바뀌지 않는다
    expect(api.setSettings.mock.calls.length).toBe(calls);
  });
});
