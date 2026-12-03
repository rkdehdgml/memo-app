import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { FormatToolbar } from "./FormatToolbar";
import { MENUS } from "../menuItems";

const fmtItems = MENUS.find((m) => m.label === "서식")!.items.filter((i): i is Exclude<typeof i, "-"> => i !== "-");

describe("서식 아이콘 줄", () => {
  it("서식 메뉴의 모든 항목이 이름 있는 버튼으로 있고, 누르면 같은 핸들러가 실행된다", () => {
    const handlers = Object.fromEntries(fmtItems.map((i) => [i.id, vi.fn()]));
    render(<FormatToolbar handlers={handlers} />);
    for (const it of fmtItems) {
      fireEvent.click(screen.getByRole("button", { name: it.label }));
      expect(handlers[it.id], it.id).toHaveBeenCalledTimes(1);
    }
  });

  it("편집할 메모가 없으면(핸들러 없음) 모두 비활성이고, 눌러도 오류가 없다", () => {
    render(<FormatToolbar handlers={{}} />);
    const icons = screen.getAllByRole("button").filter((b) => !/서식 줄/.test(b.getAttribute("aria-label") ?? ""));
    expect(icons).toHaveLength(fmtItems.length);
    for (const b of icons) {
      expect(b).toBeDisabled();
      fireEvent.click(b);
    }
  });

  it("툴팁에 단축키가 보이고, mousedown이 편집기 선택을 빼앗지 않는다", () => {
    render(<FormatToolbar handlers={{ "fmt.bold": vi.fn() }} />);
    const b = screen.getByRole("button", { name: "굵게" });
    expect(b.title).toBe("굵게 (Ctrl+B)");
    const ev = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    b.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
  });

  it("접기 버튼은 onToggle을 부르고, 접힌 상태에는 펼치기 버튼만 남는다", () => {
    const onToggle = vi.fn();
    const { rerender } = render(<FormatToolbar handlers={{ "fmt.bold": vi.fn() }} onToggle={onToggle} />);
    fireEvent.click(screen.getByRole("button", { name: "서식 줄 접기" }));
    expect(onToggle).toHaveBeenCalledTimes(1);
    rerender(<FormatToolbar handlers={{ "fmt.bold": vi.fn() }} hidden onToggle={onToggle} />);
    expect(screen.queryByRole("button", { name: "굵게" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "서식 줄 펼치기" }));
    expect(onToggle).toHaveBeenCalledTimes(2);
  });
});
