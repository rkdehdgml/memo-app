import { describe, expect, it } from "vitest";
import { docToMarkdown } from "./markdown";

type N = Record<string, unknown>;
const t = (text: string, ...marks: (string | N)[]): N => ({ type: "text", text, ...(marks.length ? { marks: marks.map((m) => (typeof m === "string" ? { type: m } : m)) } : {}) });
const p = (...c: N[]): N => ({ type: "paragraph", content: c });
const doc = (...c: N[]): N => ({ type: "doc", content: c });
const li = (...c: N[]): N => ({ type: "listItem", content: c });
const md = (...c: N[]) => docToMarkdown(doc(...c));

describe("docToMarkdown 블록", () => {
  it("빈 문서·본문 없는 문서·빈 문단만 있는 문서는 빈 문자열", () => {
    expect(docToMarkdown({ type: "doc" })).toBe("");
    expect(md()).toBe("");
    expect(md(p())).toBe("");
    expect(docToMarkdown(null)).toBe("");
  });
  it("문단은 빈 줄로 나누고 끝에 줄바꿈 하나", () => {
    expect(md(p(t("가")), p(t("나")))).toBe("가\n\n나\n");
  });
  it("제목 1~3은 #", () => {
    expect(md({ type: "heading", attrs: { level: 1 }, content: [t("가")] }, { type: "heading", attrs: { level: 3 }, content: [t("나")] })).toBe("# 가\n\n### 나\n");
  });
  it("글머리·번호 목록", () => {
    expect(md({ type: "bulletList", content: [li(p(t("a"))), li(p(t("b")))] })).toBe("- a\n- b\n");
    expect(md({ type: "orderedList", content: [li(p(t("a"))), li(p(t("b")))] })).toBe("1. a\n2. b\n");
    expect(md({ type: "orderedList", attrs: { start: 3 }, content: [li(p(t("a")))] })).toBe("3. a\n");
  });
  it("체크 목록", () => {
    const item = (checked: boolean, s: string) => ({ type: "taskItem", attrs: { checked }, content: [p(t(s))] });
    expect(md({ type: "taskList", content: [item(false, "할 일"), item(true, "한 일")] })).toBe("- [ ] 할 일\n- [x] 한 일\n");
  });
  it("중첩 목록은 들여쓴다(글머리 안 번호, 번호 안 글머리)", () => {
    const inner = { type: "orderedList", content: [li(p(t("x"))), li(p(t("y")))] };
    expect(md({ type: "bulletList", content: [li(p(t("a")), inner), li(p(t("b")))] })).toBe("- a\n  1. x\n  2. y\n- b\n");
    const inner2 = { type: "bulletList", content: [li(p(t("x")))] };
    expect(md({ type: "orderedList", content: [li(p(t("a")), inner2)] })).toBe("1. a\n   - x\n");
  });
  it("목록 항목 안의 두 번째 문단은 들여써서 같은 항목에 둔다", () => {
    expect(md({ type: "bulletList", content: [li(p(t("a")), p(t("b")))] })).toBe("- a\n\n  b\n");
  });
  it("인용은 줄마다 >, 여러 문단은 빈 인용줄로 잇는다", () => {
    expect(md({ type: "blockquote", content: [p(t("가")), p(t("나"))] })).toBe("> 가\n>\n> 나\n");
  });
  it("코드 블록은 펜스와 언어, 내용은 이스케이프하지 않는다", () => {
    expect(md({ type: "codeBlock", attrs: { language: "js" }, content: [t("a*b_c")] })).toBe("```js\na*b_c\n```\n");
    expect(md({ type: "codeBlock", content: [t("x")] })).toBe("```\nx\n```\n");
  });
  it("코드 안에 ``` 가 있으면 더 긴 펜스를 쓴다", () => {
    expect(md({ type: "codeBlock", content: [t("```\nin\n```")] })).toBe("````\n```\nin\n```\n````\n");
  });
  it("구분선은 ---", () => {
    expect(md(p(t("가")), { type: "horizontalRule" }, p(t("나")))).toBe("가\n\n---\n\n나\n");
  });
  it("표는 GFM, 첫 줄이 머리, 셀 안 굵게·| 이스케이프·줄바꿈은 <br>", () => {
    const cell = (type: string, ...c: N[]) => ({ type, content: [p(...c)] });
    const table = {
      type: "table",
      content: [
        { type: "tableRow", content: [cell("tableHeader", t("이름")), cell("tableHeader", t("값"))] },
        { type: "tableRow", content: [cell("tableCell", t("굵게", "bold")), { type: "tableCell", content: [p(t("a|b")), p(t("둘째"))] }] },
      ],
    };
    expect(md(table)).toBe("| 이름 | 값 |\n| --- | --- |\n| **굵게** | a\\|b<br>둘째 |\n");
  });
  it("머리 칸 없이 셀만 있는 표도 첫 줄을 머리로 쓴다", () => {
    const c = (s: string) => ({ type: "tableCell", content: [p(t(s))] });
    expect(md({ type: "table", content: [{ type: "tableRow", content: [c("a")] }, { type: "tableRow", content: [c("b")] }] })).toBe("| a |\n| --- |\n| b |\n");
  });
  it("모르는 블록은 버리지 않고 안의 글자를 문단으로 낸다", () => {
    expect(md({ type: "mystery", content: [p(t("살아남음"))] })).toBe("살아남음\n");
  });
});

describe("docToMarkdown 글자 모양", () => {
  it("굵게·기울임·취소선·코드", () => {
    expect(md(p(t("가", "bold"), t(" "), t("나", "italic"), t(" "), t("다", "strike"), t(" "), t("e", "code")))).toBe("**가** *나* ~~다~~ `e`\n");
  });
  it("밑줄·형광펜은 HTML 태그", () => {
    expect(md(p(t("가", "underline"), t("나", "highlight")))).toBe("<u>가</u><mark>나</mark>\n");
  });
  it("겹친 표시는 안쪽부터 감싼다", () => {
    expect(md(p(t("가", "bold", "italic")))).toBe("***가***\n");
  });
  it("표시 안쪽의 앞뒤 공백은 밖으로 뺀다(마크다운이 깨지지 않게)", () => {
    expect(md(p(t(" 가 ", "bold")))).toBe(" **가** \n");
  });
  it("링크는 [글](주소), 주소의 괄호·공백은 인코딩", () => {
    expect(md(p(t("사이트", { type: "link", attrs: { href: "https://e.com/a b(1)" } })))).toBe("[사이트](https://e.com/a%20b%281%29)\n");
  });
  it("굵게 링크", () => {
    expect(md(p(t("x", "bold", { type: "link", attrs: { href: "https://e.com" } })))).toBe("[**x**](https://e.com)\n");
  });
  it("강제 줄바꿈은 두 칸 공백+줄바꿈", () => {
    expect(md(p(t("가"), { type: "hardBreak" }, t("나")))).toBe("가  \n나\n");
  });
  it("글자 속 마크다운 기호는 이스케이프한다", () => {
    expect(md(p(t("a*b_c`d[e]f\\g")))).toBe("a\\*b\\_c\\`d\\[e\\]f\\\\g\n");
  });
  it("줄 맨 앞의 #, >, -, +, 숫자. 도 이스케이프해 제목·목록으로 바뀌지 않게 한다", () => {
    expect(md(p(t("# 제목 아님")))).toBe("\\# 제목 아님\n");
    expect(md(p(t("> 인용 아님")))).toBe("\\> 인용 아님\n");
    expect(md(p(t("- 목록 아님")))).toBe("\\- 목록 아님\n");
    expect(md(p(t("1. 번호 아님")))).toBe("1\\. 번호 아님\n");
  });
  it("코드 표시 안의 백틱은 더 긴 백틱으로 감싼다", () => {
    expect(md(p(t("a`b", "code")))).toBe("``a`b``\n");
  });
  it("한글·이모지는 그대로", () => {
    expect(md(p(t("안녕 😀")))).toBe("안녕 😀\n");
  });
});

describe("docToMarkdown 들여쓴 블록 기호", () => {
  it("글자 앞에 공백 0~3칸을 두고 시작하는 #·>·-·1.·---는 이스케이프한다(그대로 두면 제목·인용·목록·구분선이 된다)", () => {
    expect(md(p(t("  # 제목")))).toBe(String.raw`  \# 제목` + "\n");
    expect(md(p(t("   > 말")))).toBe(String.raw`   \> 말` + "\n");
    expect(md(p(t(" - 항목")))).toBe(String.raw`  \- 항목`.slice(1) + "\n");
    expect(md(p(t("  1. 항목")))).toBe(String.raw`  1\. 항목` + "\n");
    expect(md(p(t(" ---")))).toBe(String.raw` \---` + "\n");
    expect(md(p(t("    # 네 칸은 코드 블록이라 그대로")))).toBe("    # 네 칸은 코드 블록이라 그대로\n");
  });
});

describe("큰 코드 블록", () => {
  it("백틱 묶음이 아주 많아도 변환한다", () => {
    const text = "`a".repeat(200_000);
    const md = docToMarkdown({ type: "doc", content: [{ type: "codeBlock", content: [{ type: "text", text }] }] });
    expect(md).toContain(text);
  });
});
