import { describe, expect, it } from "vitest";
import { FONT_CHOICES, SYSTEM_FONT, fontStack } from "./fontChoices";

describe("fontChoices 경우의 수", () => {
  it("모든 선택지의 글꼴 스택이 만들어지고 따옴표 밖 특수문자가 끼지 않는다", () => {
    for (const f of FONT_CHOICES) {
      expect(f.id).toMatch(/^[a-z0-9-]+$/);
      const stack = fontStack(f.id)!;
      expect(stack.startsWith(`"${f.family}"`)).toBe(true);
      expect(stack).not.toMatch(/[;{}<>]/);
    }
  });
  it("대소문자·공백이 다른 값, 속성 주입 시도는 모두 테마 기본", () => {
    for (const v of ["Jua", " jua", "jua ", "jua;color:red", "constructor", "__proto__", "toString"]) expect(fontStack(v), v).toBeNull();
  });
});

describe("fontChoices", () => {
  it("번들 글꼴 20개를 가진다", () => {
    expect(FONT_CHOICES).toHaveLength(20);
    expect(new Set(FONT_CHOICES.map((f) => f.id)).size).toBe(20);
  });
  it("빈 값·모르는 값은 테마 기본(null), system은 시스템 글꼴, 나머지는 해당 글꼴 먼저", () => {
    expect(fontStack("")).toBeNull();
    expect(fontStack(undefined)).toBeNull();
    expect(fontStack("evil;}")).toBeNull();
    expect(fontStack(SYSTEM_FONT)).toContain("Malgun Gothic");
    expect(fontStack("jua")).toMatch(/^"Jua"/);
  });
});
