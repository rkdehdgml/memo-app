import { describe, expect, it } from "vitest";
import { placeMenu } from "./placeMenu";

describe("placeMenu", () => {
  const view = { width: 1000, height: 600 };
  it("충분한 자리가 있으면 커서 아래·같은 x에 둔다", () => {
    expect(placeMenu({ left: 100, top: 100, bottom: 120 }, 240, 200, view)).toEqual({ left: 100, top: 124, maxHeight: 200 });
  });
  it("오른쪽 끝(오른쪽 정렬 문단)에서는 화면 안으로 당긴다", () => {
    expect(placeMenu({ left: 980, top: 100, bottom: 120 }, 240, 200, view).left).toBe(1000 - 240 - 8);
  });
  it("아래 자리가 모자라면 커서 위에 둔다", () => {
    expect(placeMenu({ left: 100, top: 560, bottom: 580 }, 240, 200, view).top).toBe(560 - 4 - 200);
  });
  it("위아래 모두 모자라면 더 넓은 쪽에 두고 높이를 줄인다(커서를 덮지 않는다)", () => {
    expect(placeMenu({ left: 5, top: 100, bottom: 120 }, 240, 900, { width: 1000, height: 300 })).toEqual({ left: 8, top: 124, maxHeight: 168 });
  });
  it("낮은 창에서 커서가 가운데면 커서를 덮지 않는다", () => {
    const caret = { left: 744, top: 220, bottom: 252 };
    const p = placeMenu(caret, 240, 280, { width: 800, height: 520 });
    expect(p.top >= caret.bottom || p.top + p.maxHeight <= caret.top).toBe(true);
    expect(p.top).toBeGreaterThanOrEqual(8);
    expect(p.top + p.maxHeight).toBeLessThanOrEqual(520 - 8);
  });
  it("위쪽이 더 넓으면 위에 두고 줄인다", () => {
    const p = placeMenu({ left: 100, top: 300, bottom: 320 }, 240, 400, { width: 800, height: 400 });
    expect(p).toEqual({ left: 100, top: 8, maxHeight: 288 });
  });
});
