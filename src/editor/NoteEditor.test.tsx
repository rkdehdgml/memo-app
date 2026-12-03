import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NoteFile } from "../api";

const api = vi.hoisted(() => ({ readNote: vi.fn(), writeNote: vi.fn() }));
vi.mock("../api", async (orig) => ({ ...(await orig<typeof import("../api")>()), api }));

import { flushAll } from "../flush";
import { getActiveEditor } from "./activeEditor";
import { NoteEditor } from "./NoteEditor";

const note = (text: string, extra: object[] = []): NoteFile => ({
  version: 1, title: "t", updatedAt: "2026-12-03T00:00:00Z",
  doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }, ...extra] },
});

beforeEach(() => {
  api.readNote.mockReset().mockResolvedValue(note("안녕"));
  api.writeNote.mockReset().mockResolvedValue(undefined);
});

const type = (text: string) => act(() => { getActiveEditor()!.commands.insertContent(text); });
const BLOCKED = "이 메모를 읽을 수 없어 편집을 막았습니다. 파일은 그대로 있습니다.";

describe("NoteEditor", () => {
  it("메모를 읽어 본문을 보여준다", async () => {
    render(<NoteEditor path="a.note.json" autosaveDelayMs={20} />);
    expect(await screen.findByText("안녕")).toBeInTheDocument();
    expect(api.readNote).toHaveBeenCalledWith("a.note.json");
  });

  it.each(["메모 파일이 손상되었습니다", "이 메모는 더 새 버전의 앱에서 만들어졌습니다"])(
    "읽기 오류(%s)면 오류 배너를 띄우고 편집기를 만들지 않으며 저장하지 않는다",
    async (msg) => {
      api.readNote.mockRejectedValue(msg);
      const onStatus = vi.fn();
      render(<NoteEditor path="a.note.json" autosaveDelayMs={20} onStatus={onStatus} />);
      expect(await screen.findByRole("alert")).toHaveTextContent(BLOCKED);
      expect(screen.queryByRole("textbox")).toBeNull();
      expect(getActiveEditor()).toBeNull();
      await flushAll();
      await new Promise((r) => setTimeout(r, 120));
      expect(api.writeNote).not.toHaveBeenCalled();
      expect(onStatus).toHaveBeenLastCalledWith(expect.objectContaining({ state: "blocked" }));
    },
  );

  it("입력하면 지연 뒤 제목(첫 제목 1)과 문서를 저장한다", async () => {
    render(<NoteEditor path="개인/a.note.json" autosaveDelayMs={20} />);
    await screen.findByText("안녕");
    act(() => { getActiveEditor()!.commands.setContent({ type: "doc", content: [{ type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "새 제목" }] }] }, { emitUpdate: true }); });
    await waitFor(() => expect(api.writeNote).toHaveBeenCalledTimes(1));
    const [path, title, doc] = api.writeNote.mock.calls[0];
    expect([path, title]).toEqual(["개인/a.note.json", "새 제목"]);
    expect(JSON.stringify(doc)).toContain("새 제목");
  });

  it("첫 제목이 없으면 파일 이름이 제목이다", async () => {
    const onTitleChange = vi.fn();
    render(<NoteEditor path="개인/계획.note.json" autosaveDelayMs={20} onTitleChange={onTitleChange} />);
    await screen.findByText("안녕");
    await type("!");
    await waitFor(() => expect(api.writeNote).toHaveBeenCalled());
    expect(api.writeNote.mock.calls[0][1]).toBe("계획");
    expect(onTitleChange).toHaveBeenLastCalledWith("계획");
  });

  it("flushAll은 지연을 기다리지 않고 바로 저장한다", async () => {
    render(<NoteEditor path="a.note.json" autosaveDelayMs={60_000} />);
    await screen.findByText("안녕");
    await type("저장해줘");
    expect(api.writeNote).not.toHaveBeenCalled();
    await flushAll();
    expect(api.writeNote).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(api.writeNote.mock.calls[0][2])).toContain("저장해줘");
  });

  it("닫을 때(언마운트) 저장 안 된 입력을 먼저 저장한다", async () => {
    const { unmount } = render(<NoteEditor path="a.note.json" autosaveDelayMs={60_000} />);
    await screen.findByText("안녕");
    await type("마지막 입력");
    unmount();
    await waitFor(() => expect(api.writeNote).toHaveBeenCalledTimes(1));
    expect(JSON.stringify(api.writeNote.mock.calls[0][2])).toContain("마지막 입력");
  });

  it("다른 메모로 바꾸면 이전 메모의 입력은 이전 경로에 저장되고 새 메모는 덮어쓰지 않는다", async () => {
    api.readNote.mockImplementation(async (p: string) => note(p === "a.note.json" ? "에이" : "비"));
    const { rerender } = render(<NoteEditor path="a.note.json" autosaveDelayMs={60_000} />);
    await screen.findByText("에이");
    await type("A에만");
    rerender(<NoteEditor path="b.note.json" autosaveDelayMs={60_000} />);
    await screen.findByText("비");
    await flushAll();
    const paths = api.writeNote.mock.calls.map((c) => c[0]);
    expect(paths).toEqual(["a.note.json"]);
    expect(JSON.stringify(api.writeNote.mock.calls[0][2])).toContain("A에만");
  });

  it("느리게 도착한 이전 메모의 읽기 결과가 새 메모를 덮어쓰지 않는다", async () => {
    let finishA!: (n: NoteFile) => void;
    api.readNote.mockImplementation((p: string) => (p === "a.note.json" ? new Promise<NoteFile>((r) => { finishA = r; }) : Promise.resolve(note("비"))));
    const { rerender } = render(<NoteEditor path="a.note.json" autosaveDelayMs={20} />);
    await act(async () => {}); // A의 읽기가 시작되도록(저장 대기 한 번 뒤) 한 틱 보낸다
    rerender(<NoteEditor path="b.note.json" autosaveDelayMs={20} />);
    await screen.findByText("비");
    await act(async () => { finishA(note("에이")); });
    expect(screen.queryByText("에이")).toBeNull();
    expect(screen.getByText("비")).toBeInTheDocument();
  });

  it("본문 링크를 눌러도 앱 안에서 이동하지 않는다", async () => {
    api.readNote.mockResolvedValue({
      ...note("x"),
      doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "바로가기", marks: [{ type: "link", attrs: { href: "https://example.com" } }] }] }] },
    });
    render(<NoteEditor path="a.note.json" autosaveDelayMs={20} />);
    const a = await screen.findByText("바로가기");
    const ev = new MouseEvent("click", { bubbles: true, cancelable: true });
    a.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
  });

  it("저장 실패는 상태로 알리고 다음 입력에서 다시 시도한다", async () => {
    api.writeNote.mockRejectedValueOnce("디스크 오류").mockResolvedValue(undefined);
    const onStatus = vi.fn();
    render(<NoteEditor path="a.note.json" autosaveDelayMs={20} onStatus={onStatus} />);
    await screen.findByText("안녕");
    await type("1");
    await waitFor(() => expect(onStatus).toHaveBeenCalledWith(expect.objectContaining({ state: "error" })));
    await type("2");
    await waitFor(() => expect(onStatus).toHaveBeenLastCalledWith(expect.objectContaining({ state: "saved" })));
    expect(api.writeNote).toHaveBeenCalledTimes(2);
  });

  it("글자 수를 알려준다(공백·줄바꿈 제외)", async () => {
    const onStatus = vi.fn();
    render(<NoteEditor path="a.note.json" autosaveDelayMs={20} onStatus={onStatus} />);
    await screen.findByText("안녕");
    await waitFor(() => expect(onStatus).toHaveBeenCalledWith({ state: "saved", chars: 2 }));
  });

  it("슬래시를 치면 블록 메뉴가 열리고 항목을 고르면 블록이 바뀐다", async () => {
    render(<NoteEditor path="a.note.json" autosaveDelayMs={60_000} />);
    await screen.findByText("안녕");
    await act(async () => { getActiveEditor()!.commands.setContent({ type: "doc", content: [{ type: "paragraph" }] }); getActiveEditor()!.commands.focus("end"); });
    await type("/표");
    const menu = await screen.findByRole("listbox", { name: "블록 메뉴" });
    fireEvent.mouseDown(await screen.findByRole("option", { name: /^표/ }));
    expect(menu).not.toBeInTheDocument();
    expect(getActiveEditor()!.getJSON().content?.map((n) => n.type)).toContain("table");
    expect(getActiveEditor()!.getText()).not.toContain("/표");
  });

  it("방향키로 고른 항목은 메뉴 스크롤 안으로 들어오고, 위쪽 끝에서 ↑는 마지막 항목으로 돈다", async () => {
    const scrolled: string[] = [];
    Element.prototype.scrollIntoView = function (this: Element) { scrolled.push(this.textContent ?? ""); };
    render(<NoteEditor path="a.note.json" autosaveDelayMs={60_000} />);
    await screen.findByText("안녕");
    await act(async () => { getActiveEditor()!.commands.setContent({ type: "doc", content: [{ type: "paragraph" }] }); getActiveEditor()!.commands.focus("end"); });
    await type("/");
    const options = await screen.findAllByRole("option");
    fireEvent.keyDown(getActiveEditor()!.view.dom, { key: "ArrowUp" });
    await waitFor(() => expect((() => { const o = screen.getAllByRole("option"); return o[o.length - 1]; })()).toHaveAttribute("aria-selected", "true"));
    expect(scrolled[scrolled.length - 1]).toBe(options[options.length - 1].textContent);
  });

  it("자동 저장으로 상태가 바뀌어도 메뉴 스크롤을 되돌리지 않는다(선택이 바뀔 때만 스크롤)", async () => {
    let calls = 0;
    Element.prototype.scrollIntoView = function () { calls++; };
    render(<NoteEditor path="a.note.json" autosaveDelayMs={20} />);
    await screen.findByText("안녕");
    await act(async () => { getActiveEditor()!.commands.setContent({ type: "doc", content: [{ type: "paragraph" }] }); getActiveEditor()!.commands.focus("end"); });
    await type("/");
    await screen.findByRole("listbox", { name: "블록 메뉴" });
    const before = calls;
    await act(async () => { await new Promise((r) => setTimeout(r, 120)); }); // 자동 저장이 돌아 상태가 바뀐다
    expect(calls).toBe(before);
  });

  const openMenuAt = async (pos: { left: number; top: number; bottom: number }) => {
    render(<NoteEditor path="a.note.json" autosaveDelayMs={60_000} />);
    await screen.findByText("안녕");
    const ed = getActiveEditor()!;
    const coords = vi.spyOn(ed.view, "coordsAtPos").mockImplementation(() => ({ ...pos, right: pos.left }));
    await act(async () => { ed.commands.setContent({ type: "doc", content: [{ type: "paragraph" }] }); ed.commands.focus("end"); });
    await type("/");
    const menu = await screen.findByRole("listbox", { name: "블록 메뉴" });
    return { menu, coords };
  };

  it("본문 스크롤·창 크기 변경에도 메뉴는 닫히지 않고 커서를 따라간다(입력 직후 자동 스크롤 포함)", async () => {
    const { menu, coords } = await openMenuAt({ left: 100, top: 100, bottom: 120 });
    expect(menu.style.top).toBe("124px");
    coords.mockImplementation(() => ({ left: 100, top: 40, bottom: 60, right: 100 })); // 스크롤로 커서가 올라갔다
    act(() => { document.body.dispatchEvent(new Event("scroll")); });
    expect(screen.getByRole("listbox", { name: "블록 메뉴" }).style.top).toBe("64px");
    coords.mockImplementation(() => ({ left: 30, top: 40, bottom: 60, right: 30 })); // 사이드바를 접어 본문이 왼쪽으로 이동
    act(() => { window.dispatchEvent(new Event("resize")); });
    expect(screen.getByRole("listbox", { name: "블록 메뉴" }).style.left).toBe("30px");
  });

  it("메뉴 안을 스크롤할 때는 위치를 다시 계산하지 않는다", async () => {
    const { menu, coords } = await openMenuAt({ left: 100, top: 100, bottom: 120 });
    const calls = coords.mock.calls.length;
    act(() => { menu.dispatchEvent(new Event("scroll")); });
    expect(coords.mock.calls.length).toBe(calls);
  });

  it("좌표를 구할 수 없으면 낡은 위치에 두지 않고 닫는다", async () => {
    const { coords } = await openMenuAt({ left: 100, top: 100, bottom: 120 });
    coords.mockImplementation(() => { throw new Error("detached"); });
    act(() => { window.dispatchEvent(new Event("resize")); });
    expect(screen.queryByRole("listbox", { name: "블록 메뉴" })).toBeNull();
  });

  it("입력 위치가 본문 스크롤 영역 밖으로 밀려나면 메뉴를 닫고, 영역 안이면 유지한다", async () => {
    const { coords } = await openMenuAt({ left: 100, top: 100, bottom: 120 });
    const ed = getActiveEditor()!;
    const page = { getBoundingClientRect: () => ({ top: 50, bottom: 500, height: 450 }) } as unknown as Element;
    vi.spyOn(ed.view.dom, "closest").mockReturnValue(page);
    coords.mockImplementation(() => ({ left: 100, top: 200, bottom: 220, right: 100 })); // 영역 안
    act(() => { document.body.dispatchEvent(new Event("scroll")); });
    expect(screen.queryByRole("listbox", { name: "블록 메뉴" })).not.toBeNull();
    coords.mockImplementation(() => ({ left: 100, top: -80, bottom: -60, right: 100 })); // 영역 위로 밀려남
    act(() => { document.body.dispatchEvent(new Event("scroll")); });
    expect(screen.queryByRole("listbox", { name: "블록 메뉴" })).toBeNull();
  });

  it("가로로 영역 밖으로 밀려도 닫고, 숨은 상태에서 다른 편집(정렬)이 일어나도 다시 열리지 않는다", async () => {
    const { coords } = await openMenuAt({ left: 100, top: 100, bottom: 120 });
    const ed = getActiveEditor()!;
    const page = { getBoundingClientRect: () => ({ top: 50, bottom: 500, left: 250, right: 900, height: 450 }) } as unknown as Element;
    vi.spyOn(ed.view.dom, "closest").mockReturnValue(page);
    coords.mockImplementation(() => ({ left: 100, top: 200, bottom: 220, right: 110 })); // 가로로 영역 왼쪽 밖
    act(() => { document.body.dispatchEvent(new Event("scroll")); });
    expect(screen.queryByRole("listbox", { name: "블록 메뉴" })).toBeNull();
    await act(async () => { ed.chain().focus().setTextAlign("center").run(); }); // 선택 갱신이 일어나도
    expect(screen.queryByRole("listbox", { name: "블록 메뉴" })).toBeNull();
  });

  it("메뉴 높이만 줄어도 고른 항목을 다시 보이게 스크롤한다", async () => {
    const scrolled: string[] = [];
    Element.prototype.scrollIntoView = function (this: Element) { scrolled.push(this.textContent ?? ""); };
    const { coords } = await openMenuAt({ left: 100, top: 300, bottom: 320 });
    const before = scrolled.length;
    coords.mockImplementation(() => ({ left: 100, top: 150, bottom: 170, right: 100 }));
    const h = window.innerHeight;
    Object.defineProperty(window, "innerHeight", { value: 300, configurable: true }); // 위·아래 모두 모자라 maxHeight가 줄어든다
    act(() => { window.dispatchEvent(new Event("resize")); });
    Object.defineProperty(window, "innerHeight", { value: h, configurable: true });
    expect(scrolled.length).toBeGreaterThan(before);
  });

  it("편집기 밖(상단 메뉴 등)을 누르면 블록 메뉴를 닫고, 메뉴 안·편집기 안을 누르면 유지한다", async () => {
    const { menu } = await openMenuAt({ left: 100, top: 100, bottom: 120 });
    const outside = document.createElement("button");
    document.body.appendChild(outside);
    fireEvent.mouseDown(menu);
    expect(screen.queryByRole("listbox", { name: "블록 메뉴" })).not.toBeNull();
    fireEvent.mouseDown(getActiveEditor()!.view.dom);
    expect(screen.queryByRole("listbox", { name: "블록 메뉴" })).not.toBeNull();
    fireEvent.mouseDown(outside);
    expect(screen.queryByRole("listbox", { name: "블록 메뉴" })).toBeNull();
    outside.remove();
  });
});
