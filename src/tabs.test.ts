import { describe, expect, it } from "vitest";
import { tabsReducer, type TabsState } from "./tabs";

const st = (open: string[], active: string | null): TabsState => ({ open, active });

describe("tabsReducer", () => {
  it("open은 새 탭을 끝에 붙이고 활성으로 만든다", () => {
    expect(tabsReducer(st(["a"], "a"), { type: "open", path: "b" })).toEqual(st(["a", "b"], "b"));
  });

  it("이미 열려 있으면 순서를 바꾸지 않고 활성만 옮긴다", () => {
    expect(tabsReducer(st(["a", "b"], "b"), { type: "open", path: "a" })).toEqual(st(["a", "b"], "a"));
  });

  it("활성 탭을 닫으면 오른쪽 이웃이 활성이 된다", () => {
    expect(tabsReducer(st(["a", "b", "c"], "b"), { type: "close", path: "b" })).toEqual(st(["a", "c"], "c"));
  });

  it("오른쪽 이웃이 없으면 왼쪽, 둘 다 없으면 null", () => {
    expect(tabsReducer(st(["a", "b"], "b"), { type: "close", path: "b" })).toEqual(st(["a"], "a"));
    expect(tabsReducer(st(["a"], "a"), { type: "close", path: "a" })).toEqual(st([], null));
  });

  it("활성이 아닌 탭을 닫아도 활성은 그대로", () => {
    expect(tabsReducer(st(["a", "b", "c"], "c"), { type: "close", path: "a" })).toEqual(st(["b", "c"], "c"));
  });

  it("없는 탭 닫기·빈 상태에서 닫기는 무시한다", () => {
    const s = st(["a"], "a");
    expect(tabsReducer(s, { type: "close", path: "zzz" })).toBe(s);
    const empty = st([], null);
    expect(tabsReducer(empty, { type: "close", path: "a" })).toBe(empty);
  });

  it("rename은 경로를 바꾸고 활성도 따라간다", () => {
    expect(tabsReducer(st(["a.note.json", "b.note.json"], "a.note.json"), { type: "rename", from: "a.note.json", to: "c.note.json" }))
      .toEqual(st(["c.note.json", "b.note.json"], "c.note.json"));
  });

  it("폴더 이름 바꾸기는 하위 탭 경로의 앞부분을 바꾼다", () => {
    expect(tabsReducer(st(["개인/a.note.json", "개인2/b.note.json"], "개인/a.note.json"), { type: "rename", from: "개인", to: "사생활" }))
      .toEqual(st(["사생활/a.note.json", "개인2/b.note.json"], "사생활/a.note.json"));
  });

  it("remove는 그 경로와 폴더 하위 탭을 모두 닫는다(이름이 같은 접두어인 형제는 남긴다)", () => {
    const s = st(["개인/a.note.json", "개인/계획/b.note.json", "개인2/c.note.json"], "개인/계획/b.note.json");
    expect(tabsReducer(s, { type: "remove", path: "개인" })).toEqual(st(["개인2/c.note.json"], "개인2/c.note.json"));
  });

  it("remove로 활성 탭이 사라지면 남은 탭 중 가까운 쪽이 활성이 된다", () => {
    const s = st(["a.note.json", "x/b.note.json", "x/c.note.json", "d.note.json"], "x/c.note.json");
    expect(tabsReducer(s, { type: "remove", path: "x" })).toEqual(st(["a.note.json", "d.note.json"], "d.note.json"));
  });

  it("restoreInitial은 시작 때 복원하되, 그 사이 사용자가 연 탭은 지우지 않고 그 탭을 활성으로 둔다", () => {
    expect(tabsReducer(st(["c"], "c"), { type: "restoreInitial", state: st(["a", "b"], "b") })).toEqual(st(["a", "b", "c"], "c"));
    expect(tabsReducer(st(["b"], "b"), { type: "restoreInitial", state: st(["a", "b"], "a") })).toEqual(st(["a", "b"], "b")); // 중복 없이, 사용자의 선택이 우선
    expect(tabsReducer(st([], null), { type: "restoreInitial", state: st(["a", "b"], "b") })).toEqual(st(["a", "b"], "b")); // 사용자가 안 건드렸으면 그대로 복원
    expect(tabsReducer(st([], null), { type: "restoreInitial", state: st([], null) })).toEqual(st([], null));
  });

  it("restore는 저장된 상태로 되돌리되 active가 open에 없으면 null로 보정한다", () => {
    expect(tabsReducer(st([], null), { type: "restore", state: st(["a", "b"], "b") })).toEqual(st(["a", "b"], "b"));
    expect(tabsReducer(st([], null), { type: "restore", state: st(["a"], "zzz") })).toEqual(st(["a"], "a"));
    expect(tabsReducer(st([], null), { type: "restore", state: st(["a", "a"], null) })).toEqual(st(["a"], "a"));
  });
});
