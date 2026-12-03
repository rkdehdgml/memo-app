import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { TreeNode } from "../api";
import { Sidebar } from "./Sidebar";
import { TabBar, tabId } from "./TabBar";

const note = (path: string, name: string): TreeNode => ({ name, path, kind: "note", children: [] });
const tree: TreeNode[] = [
  { name: "개인", path: "개인", kind: "folder", children: [note("개인/a.note.json", "a")] },
  note("빠른.note.json", "빠른"),
];
const row = (name: string) => screen.getByRole("treeitem", { name });

function side(over: Partial<React.ComponentProps<typeof Sidebar>> = {}) {
  const onToggle = vi.fn();
  const onOpen = vi.fn();
  render(<Sidebar tree={tree} expanded={new Set(["개인"])} activePath={null} onToggle={onToggle} onOpen={onOpen} {...over} />);
  return { onToggle, onOpen };
}

describe("트리 키보드", () => {
  it("↓↑ Home End로 행 사이를 옮긴다", () => {
    side();
    row("개인").focus();
    fireEvent.keyDown(row("개인"), { key: "ArrowDown" });
    expect(row("a")).toHaveFocus();
    fireEvent.keyDown(row("a"), { key: "End" });
    expect(row("빠른")).toHaveFocus();
    fireEvent.keyDown(row("빠른"), { key: "ArrowUp" });
    expect(row("a")).toHaveFocus();
    fireEvent.keyDown(row("a"), { key: "Home" });
    expect(row("개인")).toHaveFocus();
  });

  it("→는 닫힌 폴더를 펴고, 펴진 폴더에서는 첫 자식으로 간다. ←는 폴더를 접거나 부모로 간다", () => {
    const { onToggle } = side();
    row("개인").focus();
    fireEvent.keyDown(row("개인"), { key: "ArrowRight" });
    expect(row("a")).toHaveFocus(); // 이미 펴져 있으므로 자식으로
    expect(onToggle).not.toHaveBeenCalled();
    fireEvent.keyDown(row("a"), { key: "ArrowLeft" });
    expect(row("개인")).toHaveFocus();
    fireEvent.keyDown(row("개인"), { key: "ArrowLeft" });
    expect(onToggle).toHaveBeenCalledWith("개인");
  });

  it("닫힌 폴더에서 →를 누르면 펼친다", () => {
    const { onToggle } = side({ expanded: new Set() });
    row("개인").focus();
    fireEvent.keyDown(row("개인"), { key: "ArrowRight" });
    expect(onToggle).toHaveBeenCalledWith("개인");
  });

  it("이름 입력칸에서 누른 공백·Enter가 행의 열기 동작으로 새지 않는다", () => {
    const { onOpen } = side({ renaming: "빠른.note.json" });
    const input = screen.getByRole("textbox", { name: "이름 바꾸기" });
    const ev = new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true });
    input.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(false); // 공백이 입력될 수 있다
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(onOpen).not.toHaveBeenCalled();
  });
});

describe("탭 키보드", () => {
  const tabs = [{ path: "a.note.json", title: "a" }, { path: "b.note.json", title: "b" }, { path: "c.note.json", title: "c" }];

  it("활성 탭만 Tab 키로 닿고(roving), 탭은 본문 패널과 연결된다", () => {
    render(<TabBar tabs={tabs} active="b.note.json" onSelect={() => {}} onClose={() => {}} />);
    expect(screen.getByRole("tab", { name: "b" })).toHaveAttribute("tabindex", "0");
    expect(screen.getByRole("tab", { name: "a" })).toHaveAttribute("tabindex", "-1");
    expect(screen.getByRole("tab", { name: "b" })).toHaveAttribute("aria-controls", "note-panel");
    expect(screen.getByRole("tab", { name: "b" })).toHaveAttribute("id", tabId("b.note.json"));
  });

  it("← → Home End로 옆 탭을 열고 끝에서 돌아온다", () => {
    const onSelect = vi.fn();
    render(<TabBar tabs={tabs} active="c.note.json" onSelect={onSelect} onClose={() => {}} />);
    const c = screen.getByRole("tab", { name: "c" });
    c.focus();
    fireEvent.keyDown(c, { key: "ArrowRight" });
    expect(onSelect).toHaveBeenLastCalledWith("a.note.json");
    fireEvent.keyDown(c, { key: "ArrowLeft" });
    expect(onSelect).toHaveBeenLastCalledWith("b.note.json");
    fireEvent.keyDown(c, { key: "Home" });
    expect(onSelect).toHaveBeenLastCalledWith("a.note.json");
    fireEvent.keyDown(c, { key: "End" });
    expect(onSelect).toHaveBeenLastCalledWith("c.note.json");
  });
});
