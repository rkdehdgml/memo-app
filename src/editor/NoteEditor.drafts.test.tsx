import { act, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ readNote: vi.fn(), writeNote: vi.fn() }));
vi.mock("../api", async (orig) => ({ ...(await orig<typeof import("../api")>()), api }));

import { clearFailed, listFailed, peekFailed, rememberFailed } from "./drafts";
import { NoteEditor } from "./NoteEditor";

const docOf = (text: string) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });
const reordered = (text: string) => ({ content: [{ content: [{ text, type: "text" }], type: "paragraph" }], type: "doc" });

beforeEach(() => {
  for (const p of listFailed()) clearFailed(p);
  api.readNote.mockReset();
  api.writeNote.mockReset().mockResolvedValue(undefined);
});

const open = async (disk: unknown) => {
  api.readNote.mockResolvedValue({ version: 1, title: "t", updatedAt: "x", doc: disk });
  render(<NoteEditor path="d.note.json" autosaveDelayMs={10} />);
};

describe("NoteEditor — 저장 못 한 초안과 파일이 갈라진 경우", () => {
  it("밖에서 파일이 바뀌었으면 초안으로 덮지 않고 파일을 보여 주며, 초안은 따로 보관한다", async () => {
    rememberFailed("d.note.json", docOf("내 초안"), docOf("옛 내용"));
    await open(docOf("밖에서 바꾼 새 내용"));
    expect(await screen.findByText("밖에서 바꾼 새 내용")).toBeInTheDocument();
    await act(async () => { await new Promise((r) => setTimeout(r, 40)); });
    expect(api.writeNote).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent("따로 보관");
    expect(listFailed()).toHaveLength(1);
    expect(peekFailed(listFailed()[0])).toEqual({ doc: docOf("내 초안") });
  });

  it("저장할 때 마지막으로 확인한 디스크 본문을 함께 보낸다", async () => {
    rememberFailed("d.note.json", docOf("내 초안"), docOf("옛 내용"));
    await open(docOf("옛 내용"));
    await screen.findByText("내 초안");
    await act(async () => { await new Promise((r) => setTimeout(r, 40)); });
    expect(api.writeNote.mock.calls[0][3]).toEqual(docOf("옛 내용"));
  });

  it("파일이 그대로면(키 순서만 달라도) 초안을 되살려 다시 저장한다", async () => {
    rememberFailed("d.note.json", docOf("내 초안"), docOf("옛 내용"));
    await open(reordered("옛 내용"));
    expect(await screen.findByText("내 초안")).toBeInTheDocument();
    await act(async () => { await new Promise((r) => setTimeout(r, 40)); });
    expect(api.writeNote).toHaveBeenCalled();
    expect(listFailed()).toEqual([]);
  });
});
