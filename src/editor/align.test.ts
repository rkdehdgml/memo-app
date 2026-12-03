import { Editor } from "@tiptap/core";
import { describe, expect, it } from "vitest";
import { buildExtensions, checkDoc } from "./extensions";
import { docToMarkdown } from "../markdown";

const make = (html: string) => new Editor({ extensions: buildExtensions(), content: html });
const aligns = (ed: Editor) => JSON.stringify(ed.getJSON()).match(/"textAlign":"(\w+)"/g) ?? [];

describe("정렬 경우의 수", () => {
  it.each(["left", "center", "right", "justify"])("%s 정렬이 저장되고 다시 열 수 있는 문서다", (a) => {
    const ed = make("<p>가나다</p>");
    ed.chain().selectAll().setTextAlign(a).run();
    const doc = ed.getJSON();
    expect(checkDoc(doc)).toBeNull();
    const again = make("");
    again.commands.setContent(doc);
    expect(aligns(again)).toEqual(aligns(ed));
    ed.destroy();
    again.destroy();
  });

  it("제목도 정렬되고, 문단 하나만 고르면 다른 문단은 그대로다", () => {
    const ed = make("<h1>제목</h1><p>첫째</p><p>둘째</p>");
    ed.commands.setTextSelection(2);
    ed.chain().setTextAlign("center").run();
    expect(aligns(ed)).toEqual(['"textAlign":"center"']);
    ed.destroy();
  });

  it("실행 취소로 정렬이 돌아가고, 다시 왼쪽으로 하면 기본으로 보인다", () => {
    const ed = make("<p>가</p>");
    ed.chain().selectAll().setTextAlign("right").run();
    ed.commands.undo();
    expect(aligns(ed)).toEqual([]);
    ed.chain().selectAll().setTextAlign("right").run();
    ed.chain().selectAll().setTextAlign("left").run();
    expect(JSON.stringify(ed.getJSON())).not.toContain("right");
    ed.destroy();
  });

  it("목록·표 안의 문단에서도 오류 없이 동작하고 문서가 유효하다", () => {
    const ed = make("<ul><li><p>항목</p></li></ul><table><tr><th>헤더</th></tr><tr><td>칸</td></tr></table>");
    ed.chain().selectAll().setTextAlign("center").run();
    expect(checkDoc(ed.getJSON())).toBeNull();
    ed.destroy();
  });

  it("알 수 없는 정렬 값은 문서에 그대로 보존되고(내용 손실 없음) 화면에는 유효한 정렬로 적용되지 않는다", () => {
    const doc = { type: "doc", content: [{ type: "paragraph", attrs: { textAlign: "diagonal" }, content: [{ type: "text", text: "x" }] }] };
    const ed = make("");
    ed.commands.setContent(doc);
    expect(JSON.stringify(ed.getJSON())).toContain("diagonal");
    expect(["center", "right", "justify"]).not.toContain(getComputedStyle(ed.view.dom.querySelector("p")!).textAlign);
    ed.destroy();
  });

  it("마크다운 내보내기는 정렬이 있어도 글자를 잃지 않는다", () => {
    const ed = make("<p>가나다</p>");
    ed.chain().selectAll().setTextAlign("center").run();
    expect(docToMarkdown(ed.getJSON())).toBe("가나다\n");
    ed.destroy();
  });
});
