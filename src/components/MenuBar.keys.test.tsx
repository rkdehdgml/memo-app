import { createEvent, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MENUS } from "../menuItems";
import { MenuBar } from "./MenuBar";

const allOn = () => Object.fromEntries(MENUS.flatMap((m) => m.items).filter((i) => i !== "-").map((i) => [(i as { id: string }).id, vi.fn()]));
const top = (name: string) => screen.getByRole("menuitem", { name });

describe("MenuBar 키보드·포커스", () => {
  it("메뉴를 마우스로 눌러도 기본 동작(포커스 이동)을 막아 편집기 선택이 유지된다", () => {
    render(<MenuBar handlers={allOn()} />);
    const ev = createEvent.mouseDown(top("편집"));
    fireEvent(top("편집"), ev);
    expect(ev.defaultPrevented).toBe(true);
  });

  it("→ ← 로 메뉴 버튼 사이를 옮기고 끝에서 돌아온다", () => {
    render(<MenuBar handlers={allOn()} />);
    top(MENUS[0].label).focus();
    fireEvent.keyDown(top(MENUS[0].label), { key: "ArrowRight" });
    expect(top(MENUS[1].label)).toHaveFocus();
    fireEvent.keyDown(top(MENUS[1].label), { key: "ArrowLeft" });
    fireEvent.keyDown(top(MENUS[0].label), { key: "ArrowLeft" });
    expect(top(MENUS[MENUS.length - 1].label)).toHaveFocus();
  });

  it("↓로 메뉴를 열면 첫 항목에 포커스가 가고, ↑↓로 항목을 옮기며, Esc로 닫고 메뉴 버튼에 포커스가 돌아온다", () => {
    render(<MenuBar handlers={allOn()} />);
    const first = top(MENUS[0].label);
    first.focus();
    fireEvent.keyDown(first, { key: "ArrowDown" });
    const menu = screen.getByRole("menu");
    const items = Array.from(menu.querySelectorAll<HTMLButtonElement>(".menu-item"));
    expect(items[0]).toHaveFocus();
    fireEvent.keyDown(items[0], { key: "ArrowDown" });
    expect(items[1]).toHaveFocus();
    fireEvent.keyDown(items[1], { key: "ArrowUp" });
    fireEvent.keyDown(items[0], { key: "ArrowUp" });
    expect(items[items.length - 1]).toHaveFocus(); // 맨 위에서 ↑ 하면 맨 아래로
    fireEvent.keyDown(items[items.length - 1], { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(first).toHaveFocus();
  });

  it("열린 메뉴에서 → 를 누르면 옆 메뉴가 열리고 그 첫 항목에 포커스가 간다", () => {
    render(<MenuBar handlers={allOn()} />);
    top(MENUS[0].label).focus();
    fireEvent.keyDown(top(MENUS[0].label), { key: "ArrowDown" });
    const item = screen.getByRole("menu").querySelector<HTMLButtonElement>(".menu-item")!;
    fireEvent.keyDown(item, { key: "ArrowRight" });
    expect(screen.getByRole("menu", { name: MENUS[1].label })).toBeInTheDocument();
    expect(screen.getByRole("menu").querySelector(".menu-item")).toHaveFocus();
  });
});
