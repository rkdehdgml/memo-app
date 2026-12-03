import { fireEvent, render, screen, within } from "@testing-library/react";
import { useReducer } from "react";
import { describe, expect, it, vi } from "vitest";
import type { TreeNode } from "../api";
import { MENUS } from "../menuItems";
import { tabsReducer } from "../tabs";
import { MenuBar } from "./MenuBar";
import { Sidebar } from "./Sidebar";
import { StatusBar } from "./StatusBar";
import { TabBar } from "./TabBar";

const note = (path: string, name: string): TreeNode => ({ name, path, kind: "note", children: [] });
const TREE: TreeNode[] = [
  { name: "개인", path: "개인", kind: "folder", children: [note("개인/a.note.json", "a")] },
  note("빠른 메모.note.json", "빠른 메모"),
];

describe("MenuBar", () => {
  it("파일·편집·서식·보기·도구·도움말 6개를 그린다", () => {
    render(<MenuBar handlers={{}} />);
    const bar = screen.getByRole("menubar");
    expect(within(bar).getAllByRole("menuitem").map((b) => b.textContent)).toEqual(["파일", "편집", "서식", "보기", "도구", "도움말"]);
  });

  it("누르면 항목과 단축키가 열리고, 연결된 항목은 실행 후 닫힌다", () => {
    const newNote = vi.fn();
    render(<MenuBar handlers={{ "file.newNote": newNote }} />);
    fireEvent.click(screen.getByRole("menuitem", { name: "파일" }));
    const item = screen.getByRole("menuitem", { name: /새 메모/ });
    expect(item).toHaveTextContent("Ctrl+N");
    fireEvent.click(item);
    expect(newNote).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("아직 연결되지 않은 항목은 비활성이다", () => {
    render(<MenuBar handlers={{}} />);
    fireEvent.click(screen.getByRole("menuitem", { name: "파일" }));
    expect(screen.getByRole("menuitem", { name: /새 폴더/ })).toBeDisabled();
  });

  it("Escape와 바깥 클릭으로 닫힌다", () => {
    render(<div><MenuBar handlers={{}} /><p>바깥</p></div>);
    fireEvent.click(screen.getByRole("menuitem", { name: "보기" }));
    expect(screen.getByRole("menu")).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    fireEvent.click(screen.getByRole("menuitem", { name: "보기" }));
    fireEvent.mouseDown(screen.getByText("바깥"));
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("메뉴 항목 id는 겹치지 않는다", () => {
    const ids = MENUS.flatMap((m) => m.items).filter((i) => i !== "-").map((i) => (i as { id: string }).id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("Sidebar", () => {
  const base = { tree: TREE, expanded: new Set<string>(), activePath: null, onToggle: vi.fn(), onOpen: vi.fn() };

  it("아이콘만 있는 버튼에는 모두 aria-label이 있다", () => {
    render(<Sidebar {...base} onNewNote={() => {}} onNewFolder={() => {}} />);
    for (const b of screen.getAllByRole("button")) expect((b.textContent ?? "").trim() || b.getAttribute("aria-label")).toBeTruthy();
    expect(screen.getByRole("button", { name: "새 메모" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "새 폴더" })).toBeInTheDocument();
  });

  it("폴더를 누르면 펼침 토글, 메모를 누르면 열기", () => {
    const onToggle = vi.fn(), onOpen = vi.fn();
    render(<Sidebar {...base} onToggle={onToggle} onOpen={onOpen} />);
    fireEvent.click(screen.getByText("개인"));
    expect(onToggle).toHaveBeenCalledWith("개인");
    fireEvent.click(screen.getByText("빠른 메모"));
    expect(onOpen).toHaveBeenCalledWith("빠른 메모.note.json");
  });

  it("펼친 폴더의 자식이 보이고 열려 있는 메모는 선택 표시가 된다", () => {
    render(<Sidebar {...base} expanded={new Set(["개인"])} activePath="개인/a.note.json" />);
    expect(screen.getByRole("treeitem", { name: "a" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("treeitem", { name: "개인" })).toHaveAttribute("aria-expanded", "true");
  });

  it("빈 저장공간에는 안내 문구가 나온다", () => {
    render(<Sidebar {...base} tree={[]} />);
    expect(screen.getByText(/메모가 없습니다/)).toBeInTheDocument();
  });
});

function Harness() {
  const [s, dispatch] = useReducer(tabsReducer, { open: ["a.note.json", "b.note.json"], active: "a.note.json" });
  return (
    <>
      <TabBar
        tabs={s.open.map((p) => ({ path: p, title: p.replace(".note.json", "") }))}
        active={s.active}
        onSelect={(path) => dispatch({ type: "open", path })}
        onClose={(path) => dispatch({ type: "close", path })}
      />
      <output>{s.active}</output>
    </>
  );
}

describe("TabBar", () => {
  it("탭을 누르면 활성이 바뀌고 aria-selected가 따라간다", () => {
    render(<Harness />);
    expect(screen.getByRole("tab", { name: /^a/ })).toHaveAttribute("aria-selected", "true");
    fireEvent.click(screen.getByRole("tab", { name: /^b/ }));
    expect(screen.getByRole("tab", { name: /^b/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: /^a/ })).toHaveAttribute("aria-selected", "false");
    expect(screen.getByRole("status")).toHaveTextContent("b.note.json");
  });

  it("닫기 버튼은 탭 이름이 들어간 aria-label을 갖고, 눌러도 다른 탭이 선택되지 않는다", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "b 닫기" }));
    expect(screen.queryByRole("tab", { name: /^b/ })).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent("a.note.json");
  });
});

describe("StatusBar", () => {
  it("저장 상태와 로컬 전용 안내를 보여준다", () => {
    render(<StatusBar status="저장됨 · 방금 전" chars={1240} />);
    expect(screen.getByText("저장됨 · 방금 전")).toBeInTheDocument();
    expect(screen.getByText(/이 PC에만 저장됨/)).toHaveTextContent("1,240자");
  });
});
