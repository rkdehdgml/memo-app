import { describe, expect, it } from "vitest";
import { MENUS, matchesShortcut } from "./menuItems";

const ev = (key: string, mods: Partial<{ ctrlKey: boolean; shiftKey: boolean; altKey: boolean }> = {}) => ({ key, ctrlKey: false, shiftKey: false, altKey: false, ...mods });

describe("matchesShortcut", () => {
  it("수정키가 정확히 같을 때만 맞는다", () => {
    expect(matchesShortcut(ev("n", { ctrlKey: true }), "Ctrl+N")).toBe(true);
    expect(matchesShortcut(ev("N", { ctrlKey: true, shiftKey: true }), "Ctrl+Shift+N")).toBe(true);
    expect(matchesShortcut(ev("n", { ctrlKey: true, shiftKey: true }), "Ctrl+N")).toBe(false);
    expect(matchesShortcut(ev("n"), "Ctrl+N")).toBe(false);
    expect(matchesShortcut(ev("\\", { ctrlKey: true }), "Ctrl+\\")).toBe(true);
  });

  it("메뉴의 모든 단축키 문자열을 해석할 수 있다", () => {
    for (const m of MENUS) for (const it of m.items) if (it !== "-" && it.shortcut) expect(() => matchesShortcut(ev("x"), it.shortcut!)).not.toThrow();
  });
});

describe("정렬 메뉴", () => {
  it("서식 메뉴에 왼쪽·가운데·오른쪽·양쪽 정렬이 있다", () => {
    const ids = MENUS.find((m) => m.label === "서식")!.items.map((i) => (i === "-" ? i : i.id));
    for (const id of ["fmt.alignLeft", "fmt.alignCenter", "fmt.alignRight", "fmt.alignJustify"]) expect(ids).toContain(id);
  });
});
