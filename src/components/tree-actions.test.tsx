import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { TreeNode } from "../api";
import { ContextMenu } from "./ContextMenu";
import { Sidebar } from "./Sidebar";

const note = (path: string, name: string): TreeNode => ({ name, path, kind: "note", children: [] });
const TREE: TreeNode[] = [
  { name: "개인", path: "개인", kind: "folder", children: [note("개인/a.note.json", "a")] },
  note("빠른 메모.note.json", "빠른 메모"),
];
const base = { tree: TREE, expanded: new Set(["개인"]), activePath: null, onToggle: vi.fn(), onOpen: vi.fn() };

describe("ContextMenu", () => {
  it("항목을 누르면 실행하고 닫는다", () => {
    const run = vi.fn(), close = vi.fn();
    render(<ContextMenu x={10} y={20} items={[{ id: "a", label: "하나", onSelect: run }]} onClose={close} />);
    fireEvent.click(screen.getByRole("menuitem", { name: "하나" }));
    expect(run).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("Escape와 바깥 클릭으로 닫힌다", () => {
    const close = vi.fn();
    render(<div><ContextMenu x={0} y={0} items={[{ id: "a", label: "하나", onSelect: () => {} }]} onClose={close} /><p>바깥</p></div>);
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.mouseDown(screen.getByText("바깥"));
    expect(close).toHaveBeenCalledTimes(2);
  });

  it("지정한 위치에 뜬다", () => {
    render(<ContextMenu x={33} y={44} items={[]} onClose={() => {}} />);
    expect(screen.getByRole("menu")).toHaveStyle({ left: "33px", top: "44px" });
  });
});

describe("Sidebar 인라인 이름 입력", () => {
  it("최상위 새 메모: 입력창이 맨 위에 생기고 Enter로 제출, Escape로 취소한다", () => {
    const onCreateSubmit = vi.fn(), onCreateCancel = vi.fn();
    render(<Sidebar {...base} creating={{ kind: "note", parent: "" }} onCreateSubmit={onCreateSubmit} onCreateCancel={onCreateCancel} />);
    const input = screen.getByRole("textbox", { name: "새 메모 이름" });
    const rows = screen.getAllByRole("treeitem");
    expect(input.compareDocumentPosition(rows[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.change(input, { target: { value: "회의록" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onCreateSubmit).toHaveBeenCalledWith("회의록");
    fireEvent.keyDown(input, { key: "Escape" });
    expect(onCreateCancel).toHaveBeenCalledTimes(1);
  });

  it("폴더 안 새 폴더: 그 폴더 행 바로 아래에 생긴다", () => {
    render(<Sidebar {...base} creating={{ kind: "folder", parent: "개인" }} onCreateSubmit={() => {}} onCreateCancel={() => {}} />);
    const input = screen.getByRole("textbox", { name: "새 폴더 이름" });
    const folder = screen.getByRole("treeitem", { name: "개인" });
    const child = screen.getByRole("treeitem", { name: "a" });
    expect(folder.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(input.compareDocumentPosition(child) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("서버가 돌려준 오류 문구를 그대로 보여주고 입력창은 유지한다", () => {
    render(<Sidebar {...base} creating={{ kind: "note", parent: "" }} inlineError="같은 이름이 이미 있습니다" onCreateSubmit={() => {}} onCreateCancel={() => {}} />);
    expect(screen.getByRole("alert")).toHaveTextContent("같은 이름이 이미 있습니다");
    expect(screen.getByRole("textbox", { name: "새 메모 이름" })).toBeInTheDocument();
  });

  it("이름 바꾸기: 현재 이름이 들어 있고 Enter로 제출한다", () => {
    const onRenameSubmit = vi.fn();
    render(<Sidebar {...base} renaming="개인/a.note.json" onRenameSubmit={onRenameSubmit} onRenameCancel={() => {}} />);
    const input = screen.getByRole("textbox", { name: "이름 바꾸기" });
    expect(input).toHaveValue("a");
    fireEvent.change(input, { target: { value: "b" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onRenameSubmit).toHaveBeenCalledWith("개인/a.note.json", "b");
  });

  it("한글 조합 중 Enter는 제출하지 않는다", () => {
    const onCreateSubmit = vi.fn();
    render(<Sidebar {...base} creating={{ kind: "note", parent: "" }} onCreateSubmit={onCreateSubmit} onCreateCancel={() => {}} />);
    const input = screen.getByRole("textbox", { name: "새 메모 이름" });
    fireEvent.change(input, { target: { value: "회의" } });
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    expect(onCreateSubmit).not.toHaveBeenCalled();
  });
});

describe("Sidebar 우클릭 메뉴", () => {
  it("메모: 열기·이름 바꾸기·휴지통으로 삭제", () => {
    const onOpen = vi.fn(), onStartRename = vi.fn(), onDelete = vi.fn();
    render(<Sidebar {...base} onOpen={onOpen} onStartRename={onStartRename} onDelete={onDelete} onStartCreate={() => {}} />);
    fireEvent.contextMenu(screen.getByRole("treeitem", { name: "a" }));
    const menu = screen.getByRole("menu");
    expect(within(menu).getAllByRole("menuitem").map((m) => m.textContent)).toEqual(["열기", "이름 바꾸기", "휴지통으로 삭제"]);
    fireEvent.click(within(menu).getByRole("menuitem", { name: "이름 바꾸기" }));
    expect(onStartRename).toHaveBeenCalledWith("개인/a.note.json");
    fireEvent.contextMenu(screen.getByRole("treeitem", { name: "a" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "휴지통으로 삭제" }));
    expect(onDelete).toHaveBeenCalledWith("개인/a.note.json");
    fireEvent.contextMenu(screen.getByRole("treeitem", { name: "a" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "열기" }));
    expect(onOpen).toHaveBeenCalledWith("개인/a.note.json");
  });

  it("폴더: 새 메모·새 폴더·이름 바꾸기·휴지통으로 삭제", () => {
    const onStartCreate = vi.fn();
    render(<Sidebar {...base} onStartRename={() => {}} onDelete={() => {}} onStartCreate={onStartCreate} />);
    fireEvent.contextMenu(screen.getByRole("treeitem", { name: "개인" }));
    expect(screen.getAllByRole("menuitem").map((m) => m.textContent)).toEqual(["새 메모", "새 폴더", "이름 바꾸기", "휴지통으로 삭제"]);
    fireEvent.click(screen.getByRole("menuitem", { name: "새 폴더" }));
    expect(onStartCreate).toHaveBeenCalledWith("folder", "개인");
  });

  it("F2는 선택한 항목의 이름 바꾸기를 시작한다", () => {
    const onStartRename = vi.fn();
    render(<Sidebar {...base} onStartRename={onStartRename} />);
    fireEvent.keyDown(screen.getByRole("treeitem", { name: "a" }), { key: "F2" });
    expect(onStartRename).toHaveBeenCalledWith("개인/a.note.json");
  });
});
