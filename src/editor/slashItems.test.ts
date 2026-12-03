import { Editor, type JSONContent } from "@tiptap/core";
import { afterEach, describe, expect, it } from "vitest";
import { buildExtensions } from "./extensions";
import { SLASH_ITEMS, filterSlashItems } from "./slashItems";

let editor: Editor | null = null;
const make = (content: object = { type: "doc", content: [{ type: "paragraph" }] }) => {
  editor = new Editor({ extensions: buildExtensions(), content });
  return editor;
};
afterEach(() => { editor?.destroy(); editor = null; });

const types = (e: Editor) => (e.getJSON().content ?? []).map((n) => n.type);
const item = (id: string) => SLASH_ITEMS.find((i) => i.id === id)!;

describe("SLASH_ITEMS", () => {
  it("계획서가 정한 항목이 모두 있다", () => {
    expect(SLASH_ITEMS.map((i) => i.id)).toEqual(["h1", "h2", "h3", "bullet", "ordered", "todo", "table", "quote", "code", "divider"]);
  });

  it.each([1, 2, 3])("제목 %i", (level) => {
    const e = make();
    item(`h${level}`).run(e);
    expect(e.getJSON().content?.[0]).toMatchObject({ type: "heading", attrs: { level } });
  });

  it("목록·체크·인용·코드·구분선", () => {
    for (const [id, type] of [["bullet", "bulletList"], ["ordered", "orderedList"], ["todo", "taskList"], ["quote", "blockquote"], ["code", "codeBlock"]] as const) {
      const e = make();
      item(id).run(e);
      expect(types(e)[0], id).toBe(type);
      e.destroy();
    }
    const e = make();
    item("divider").run(e);
    expect(types(e)).toContain("horizontalRule");
  });

  it("표는 3x3(첫 줄 머리글)로 들어가고 행·열을 추가·삭제할 수 있다", () => {
    const e = make();
    item("table").run(e);
    const table = (): JSONContent => (e.getJSON() as JSONContent).content!.find((n) => n.type === "table")!;
    const dims = () => [table().content!.length, table().content![0].content!.length];
    expect(dims()).toEqual([3, 3]);
    expect(table().content![0].content![0].type).toBe("tableHeader");
    expect(e.commands.addRowAfter()).toBe(true);
    expect(e.commands.addColumnAfter()).toBe(true);
    expect(dims()).toEqual([4, 4]);
    expect(e.commands.deleteRow()).toBe(true);
    expect(e.commands.deleteColumn()).toBe(true);
    expect(dims()).toEqual([3, 3]);
  });

  it("체크 목록은 중첩할 수 있다", () => {
    const e = make();
    expect(e.extensionManager.extensions.find((x) => x.name === "taskItem")?.options.nested).toBe(true);
  });
});

describe("filterSlashItems", () => {
  it("제목·키워드로 걸러내고 빈 검색어는 전부 돌려준다", () => {
    expect(filterSlashItems("").length).toBe(SLASH_ITEMS.length);
    expect(filterSlashItems("표").map((i) => i.id)).toEqual(["table"]);
    expect(filterSlashItems("h1").map((i) => i.id)).toEqual(["h1"]);
    expect(filterSlashItems("체크").map((i) => i.id)).toEqual(["todo"]);
    expect(filterSlashItems("없는명령")).toEqual([]);
  });
});

describe("확장 설정", () => {
  it("제목은 1~3단계만 만들 수 있다(이미 파일에 있는 내용은 그대로 둔다)", () => {
    const e = make();
    expect(e.commands.setHeading({ level: 4 })).toBe(false);
    expect(e.commands.setHeading({ level: 2 })).toBe(true);
    expect(e.getJSON().content?.[0]).toMatchObject({ type: "heading", attrs: { level: 2 } });
  });

  it("링크는 http·https·mailto만 걸리고 javascript:·file:은 거부된다", () => {
    const apply = (href: string) => {
      const e = make({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "링크" }] }] });
      e.commands.selectAll();
      e.commands.setLink({ href });
      const marks = e.getJSON().content?.[0].content?.[0].marks ?? [];
      e.destroy();
      return marks.some((m) => m.type === "link");
    };
    expect(apply("https://example.com")).toBe(true);
    expect(apply("http://example.com")).toBe(true);
    expect(apply("mailto:a@b.co")).toBe(true);
    expect(apply("javascript:alert(1)")).toBe(false);
    expect(apply("file:///C:/Windows/win.ini")).toBe(false);
    expect(apply("data:text/html,x")).toBe(false);
  });

  it("밑줄·형광펜 표시를 지원한다", () => {
    const e = make({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "가나" }] }] });
    e.commands.selectAll();
    e.commands.toggleUnderline();
    e.commands.toggleHighlight();
    const marks = (e.getJSON().content?.[0].content?.[0].marks ?? []).map((m) => m.type).sort();
    expect(marks).toEqual(["highlight", "underline"]);
  });
});
