import { act, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NoteFile } from "../api";

const api = vi.hoisted(() => ({ readNote: vi.fn(), writeNote: vi.fn() }));
vi.mock("../api", async (orig) => ({ ...(await orig<typeof import("../api")>()), api }));

import { flushAll } from "../flush";
import { getActiveEditor } from "./activeEditor";
import { NoteEditor } from "./NoteEditor";

const docOf = (text: string) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });
const file = (doc: unknown): NoteFile => ({ version: 1, title: "t", updatedAt: "x", doc });
const type = (text: string) => act(() => { getActiveEditor()!.commands.insertContent(text); });
const BLOCKED = "이 메모를 읽을 수 없어 편집을 막았습니다. 파일은 그대로 있습니다.";
const view = (path: string) => <NoteEditor key={path} path={path} autosaveDelayMs={20} />;

let disk: Record<string, unknown>;
beforeEach(() => {
  disk = {};
  api.readNote.mockReset().mockImplementation(async (p: string) => file(disk[p]));
  api.writeNote.mockReset().mockImplementation(async (p: string, _t: string, doc: unknown) => { disk[p] = doc; });
});

describe("NoteEditor 회귀(검토 3)", () => {
  it("A→B→A로 바로 돌아와도 A의 저장이 끝난 뒤 읽어서 마지막 입력이 보인다", async () => {
    disk = { "r1-a.note.json": docOf("에이"), "r1-b.note.json": docOf("비") };
    let release!: () => void;
    api.writeNote.mockImplementation((p: string, _t: string, doc: unknown) => new Promise<void>((res) => { release = () => { disk[p] = doc; res(); }; }));
    const { rerender } = render(view("r1-a.note.json"));
    await screen.findByText("에이");
    await type("추가");
    rerender(view("r1-b.note.json"));
    rerender(view("r1-a.note.json"));
    await act(async () => { await new Promise((r) => setTimeout(r, 60)); });
    expect(api.readNote.mock.calls.filter((c) => c[0] === "r1-a.note.json")).toHaveLength(1); // 저장이 끝나기 전에는 다시 읽지 않는다
    await act(async () => { release(); });
    expect(await screen.findByText(/추가/)).toBeInTheDocument();
    expect(api.readNote.mock.calls.filter((c) => c[0] === "r1-a.note.json")).toHaveLength(2);
  });

  it("탭을 닫을 때 저장이 실패하면 초안을 보관했다가, 다시 열면 그 초안을 보여주고 다시 저장한다", async () => {
    disk = { "r2-a.note.json": docOf("원본"), "r2-b.note.json": docOf("비") };
    const { rerender } = render(view("r2-a.note.json"));
    await screen.findByText("원본");
    await type("초안");
    api.writeNote.mockRejectedValueOnce("디스크 오류");
    rerender(view("r2-b.note.json"));
    await screen.findByText("비");
    await waitFor(() => expect(api.writeNote).toHaveBeenCalledTimes(1));
    rerender(view("r2-a.note.json"));
    expect(await screen.findByText(/초안/)).toBeInTheDocument();
    await waitFor(() => expect(api.writeNote).toHaveBeenCalledTimes(2));
    expect(JSON.stringify(disk["r2-a.note.json"])).toContain("초안");
  });

  it("현재 편집기가 모르는 블록이 들어 있으면 읽기 전용으로 막고 덮어쓰지 않는다", async () => {
    disk = { "r3.note.json": { type: "doc", content: [{ type: "legacyBlock", content: [{ type: "text", text: "옛 형식" }] }, { type: "paragraph" }] } };
    render(view("r3.note.json"));
    expect(await screen.findByRole("alert")).toHaveTextContent(BLOCKED);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(getActiveEditor()).toBeNull();
    await flushAll();
    await new Promise((r) => setTimeout(r, 80));
    expect(api.writeNote).not.toHaveBeenCalled();
  });

  it("알 수 없는 표시(mark)가 있어도 막는다", async () => {
    disk = { "r4.note.json": { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "x", marks: [{ type: "sparkle" }] }] }] } };
    render(view("r4.note.json"));
    expect(await screen.findByRole("alert")).toHaveTextContent(BLOCKED);
  });

  it("본문이 비어 있는 문서(content 없음)는 정상으로 연다", async () => {
    disk = { "r5.note.json": { type: "doc" } };
    render(view("r5.note.json"));
    expect(await screen.findByRole("textbox")).toBeInTheDocument();
  });

  it("링크의 가운데 클릭과 끌기도 막는다", async () => {
    disk = { "r6.note.json": { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "바로가기", marks: [{ type: "link", attrs: { href: "https://example.com" } }] }] }] } };
    render(view("r6.note.json"));
    const a = await screen.findByText("바로가기");
    for (const name of ["auxclick", "dragstart"]) {
      const ev = new Event(name, { bubbles: true, cancelable: true });
      a.dispatchEvent(ev);
      expect(ev.defaultPrevented, name).toBe(true);
    }
  });

  it("flushAll은 모두 저장되면 true, 저장하지 못한 입력이 남으면 false를 돌려준다", async () => {
    disk = { "r7.note.json": docOf("가") };
    render(<NoteEditor path="r7.note.json" autosaveDelayMs={60_000} />);
    await screen.findByText("가");
    await type("나");
    api.writeNote.mockRejectedValueOnce("디스크 오류");
    expect(await flushAll()).toBe(false);
    expect(await flushAll()).toBe(true);
    expect(JSON.stringify(disk["r7.note.json"])).toContain("나");
  });
});
