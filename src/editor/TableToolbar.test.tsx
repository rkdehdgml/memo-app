import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ readNote: vi.fn(), writeNote: vi.fn() }));
vi.mock("../api", async (orig) => ({ ...(await orig<typeof import("../api")>()), api }));

import { getActiveEditor } from "./activeEditor";
import { NoteEditor } from "./NoteEditor";

const doc = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "앞" }] }] };
beforeEach(() => {
  api.readNote.mockReset().mockResolvedValue({ version: 1, title: "t", updatedAt: "2026-12-03T00:00:00Z", doc });
  api.writeNote.mockReset().mockResolvedValue(undefined);
});

const open = async () => {
  render(<NoteEditor path="a.note.json" autosaveDelayMs={60_000} />);
  await screen.findByText("앞");
  const ed = getActiveEditor()!;
  await act(async () => { ed.chain().focus("end").insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(); });
  return ed;
};
const count = (ed: NonNullable<ReturnType<typeof getActiveEditor>>, tag: string) => ed.view.dom.querySelectorAll(tag).length;
const click = async (name: string) => { await act(async () => { fireEvent.click(screen.getByRole("button", { name })); }); };

describe("표 도구줄", () => {
  it("표 안에 커서가 있을 때만 보인다", async () => {
    const ed = await open();
    expect(screen.getByRole("toolbar", { name: "표 편집" })).toBeInTheDocument();
    await act(async () => { ed.commands.setTextSelection(1); });
    expect(screen.queryByRole("toolbar", { name: "표 편집" })).toBeNull();
  });

  it("행·열 추가와 삭제가 되고, 표 삭제로 표가 사라진다", async () => {
    const ed = await open();
    expect(count(ed, "tr")).toBe(3);
    await click("행 추가");
    expect(count(ed, "tr")).toBe(4);
    await click("행 삭제");
    expect(count(ed, "tr")).toBe(3);
    await click("열 추가");
    expect(ed.view.dom.querySelectorAll("tr")[0].children.length).toBe(4);
    await click("열 삭제");
    expect(ed.view.dom.querySelectorAll("tr")[0].children.length).toBe(3);
    await click("표 삭제");
    expect(count(ed, "table")).toBe(0);
    expect(screen.queryByRole("toolbar", { name: "표 편집" })).toBeNull();
    expect(ed.getText()).toContain("앞");
  });

  it("버튼을 눌러도 편집기 선택을 빼앗지 않는다(mousedown 기본 동작 막음)", async () => {
    await open();
    const ev = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    screen.getByRole("button", { name: "표 삭제" }).dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
  });
});

describe("표 도구줄 위치", () => {
  const withPage = (ed: NonNullable<ReturnType<typeof getActiveEditor>>, page: object, table: object) => {
    vi.spyOn(ed.view.dom, "closest").mockReturnValue({ getBoundingClientRect: () => page } as unknown as Element);
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      return (this.tagName === "TABLE" || this.classList.contains("tableWrapper") ? table : { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 }) as DOMRect;
    });
  };
  const toolbar = () => screen.queryByRole("toolbar", { name: "표 편집" }) as HTMLElement | null;
  const poke = (ed: NonNullable<ReturnType<typeof getActiveEditor>>) => act(async () => { ed.commands.setTextSelection(ed.state.selection.from); });

  it("표 위에 자리가 있으면 위, 없으면 아래, 둘 다 없으면 숨긴다", async () => {
    const ed = await open();
    const page = { top: 100, bottom: 700, left: 250, right: 1200, height: 600 };
    withPage(ed, page, { top: 300, bottom: 400, left: 300, right: 900, width: 600, height: 100 });
    await poke(ed);
    expect(toolbar()!.style.top).toBe("262px");
    withPage(ed, page, { top: 110, bottom: 200, left: 300, right: 900, width: 600, height: 90 });
    await poke(ed);
    expect(toolbar()!.style.top).toBe("204px");
    withPage(ed, page, { top: 110, bottom: 690, left: 300, right: 900, width: 600, height: 580 });
    await poke(ed);
    expect(toolbar()).toBeNull();
  });
});
