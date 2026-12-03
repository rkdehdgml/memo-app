import { Fragment, useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { TreeNode } from "../api";
import { flattenTree, parentOf } from "../tree";
import { ContextMenu, type ContextItem } from "./ContextMenu";

export type CreateKind = "note" | "folder";

interface Props {
  tree: TreeNode[];
  expanded: Set<string>;
  activePath: string | null;
  onToggle: (path: string) => void;
  /** 새 메모·새 폴더가 들어갈 폴더(빈 문자열이면 최상위). 표시용 */
  targetFolder?: string;
  /** 목록의 빈 곳을 눌러 폴더 선택을 푼다(= 최상위가 대상) */
  onClearTarget?: () => void;
  onOpen: (path: string) => void;
  onNewNote?: () => void;
  onNewFolder?: () => void;
  onSearch?: () => void;
  onTrash?: () => void;
  /** 이름 입력 중인 새 항목(parent는 폴더 경로, 최상위는 빈 문자열) */
  creating?: { kind: CreateKind; parent: string } | null;
  /** 이름을 바꾸는 중인 항목의 경로 */
  renaming?: string | null;
  /** 서버가 돌려준 오류 문구(입력창 아래에 그대로 보여준다) */
  inlineError?: string | null;
  onCreateSubmit?: (name: string) => void;
  onCreateCancel?: () => void;
  onRenameSubmit?: (path: string, name: string) => void;
  onRenameCancel?: () => void;
  onStartRename?: (path: string) => void;
  onStartCreate?: (kind: CreateKind, parent: string) => void;
  onDelete?: (path: string) => void;
}

const Svg = ({ children, size = 16 }: { children: React.ReactNode; size?: number }) => (
  <svg aria-hidden="true" width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
    {children}
  </svg>
);

interface NameInputProps {
  label: string;
  initial?: string;
  depth: number;
  error?: string | null;
  onSubmit: (name: string) => void;
  onCancel: () => void;
}

/** 트리 안의 이름 입력. Enter 제출, Escape 취소, 한글 조합 중 Enter는 무시한다. */
function NameInput({ label, initial = "", depth, error, onSubmit, onCancel }: NameInputProps) {
  const [value, setValue] = useState(initial);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);
  return (
    <div className="tree-edit" style={{ paddingLeft: 6 + depth * 16 }}>
      <input
        ref={input}
        className="tree-input"
        aria-label={label}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Enter") onSubmit(value);
          else if (e.key === "Escape") onCancel();
        }}
        // 아무것도 바꾸지 않고 다른 곳을 누르면 취소한다. 입력한 내용이 있으면 남겨 둔다.
        onBlur={() => (value.trim() === "" || value === initial) && onCancel()}
      />
      {error && (
        <div className="tree-error" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}

export function Sidebar(p: Props) {
  const { tree, expanded, activePath, onToggle, onOpen, creating, renaming, inlineError } = p;
  const [menu, setMenu] = useState<{ node: TreeNode | null; x: number; y: number } | null>(null);
  const rows = flattenTree(tree, expanded);

  const press = (e: KeyboardEvent, node: TreeNode, act: () => void) => {
    // 이름 입력칸에서 누른 키(공백·Enter 등)가 행의 동작으로 새지 않게 한다.
    if (e.target !== e.currentTarget) return;
    const focusRow = (i: number) => {
      const list = [...(e.currentTarget.closest('[role="tree"]')?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? [])];
      list[Math.min(list.length - 1, Math.max(0, i))]?.focus();
      return list;
    };
    const at = rows.findIndex((r) => r.node.path === node.path);
    const folder = node.kind === "folder";
    if (e.key === "ArrowDown" || e.key === "ArrowUp") focusRow(at + (e.key === "ArrowDown" ? 1 : -1));
    else if (e.key === "Home") focusRow(0);
    else if (e.key === "End") focusRow(rows.length);
    else if (e.key === "ArrowRight" && folder) {
      if (!expanded.has(node.path)) onToggle(node.path);
      else focusRow(at + 1);
    } else if (e.key === "ArrowLeft") {
      if (folder && expanded.has(node.path)) onToggle(node.path);
      else {
        const parent = rows.findIndex((r) => r.node.path === parentOf(node.path));
        if (parent >= 0) focusRow(parent);
        else return;
      }
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      act();
      return;
    } else if (e.key === "F2") {
      e.preventDefault();
      p.onStartRename?.(node.path);
      return;
    } else return;
    e.preventDefault();
  };

  // 빈 곳 우클릭: 최상위에 만들기
  const rootItems: ContextItem[] = [
    { id: "root-note", label: "새 메모 (최상위)", onSelect: () => p.onStartCreate?.("note", "") },
    { id: "root-folder", label: "새 폴더 (최상위)", onSelect: () => p.onStartCreate?.("folder", "") },
  ];

  const menuItems = (node: TreeNode): ContextItem[] => {
    const rename = { id: "rename", label: "이름 바꾸기", onSelect: () => p.onStartRename?.(node.path) };
    const del = { id: "delete", label: "휴지통으로 삭제", onSelect: () => p.onDelete?.(node.path) };
    return node.kind === "folder"
      ? [
          { id: "new-note", label: "새 메모", onSelect: () => p.onStartCreate?.("note", node.path) },
          { id: "new-folder", label: "새 폴더", onSelect: () => p.onStartCreate?.("folder", node.path) },
          rename,
          del,
        ]
      : [{ id: "open", label: "열기", onSelect: () => onOpen(node.path) }, rename, del];
  };

  const createRow = (depth: number) =>
    creating && (
      <NameInput
        key="creating"
        label={creating.kind === "note" ? "새 메모 이름" : "새 폴더 이름"}
        depth={depth}
        error={inlineError}
        onSubmit={(n) => p.onCreateSubmit?.(n)}
        onCancel={() => p.onCreateCancel?.()}
      />
    );

  return (
    <aside className="sidebar">
      <div className="side-head">
        <span className="side-title">메모 저장공간</span>
        <div className="side-actions">
          <button type="button" className="icon-btn" aria-label="새 메모" disabled={!p.onNewNote} onClick={p.onNewNote}>
            <Svg><path d="M4 2h6l3 3v9H4z" /><path d="M8.5 7v4M6.5 9h4" /></Svg>
          </button>
          <button type="button" className="icon-btn" aria-label="새 폴더" disabled={!p.onNewFolder} onClick={p.onNewFolder}>
            <Svg><path d="M2 4h4l1.5 1.5H14V13H2z" /><path d="M8 7.5v3.5M6.25 9.25h3.5" /></Svg>
          </button>
        </div>
      </div>
      <button type="button" className="search-box" disabled={!p.onSearch} onClick={p.onSearch}>
        <Svg size={14}><circle cx="6.5" cy="6.5" r="4" /><path d="M9.5 9.5l3.5 3.5" /></Svg>
        <span>메모 검색 (Ctrl+Shift+F)</span>
      </button>
      <div
        className="tree"
        role="tree"
        aria-label="메모 목록"
        onClick={(e) => { if (e.target === e.currentTarget) p.onClearTarget?.(); }}
        onContextMenu={(e) => {
          if (e.target !== e.currentTarget) return; // 항목 위 우클릭은 항목 메뉴가 처리한다
          e.preventDefault();
          setMenu({ node: null, x: e.clientX, y: e.clientY });
        }}
      >
        {creating?.parent === "" && createRow(0)}
        {rows.length === 0 && !creating && <p className="tree-empty">메모가 없습니다. 위의 ‘새 메모’로 시작해 보세요.</p>}
        {rows.map(({ node, depth }) => {
          const folder = node.kind === "folder";
          const act = () => (folder ? onToggle(node.path) : onOpen(node.path));
          return (
            <Fragment key={node.path}>
              <div
                role="treeitem"
                tabIndex={0}
                aria-level={depth + 1}
                aria-selected={folder ? undefined : node.path === activePath}
                aria-expanded={folder ? expanded.has(node.path) : undefined}
                className={(node.path === activePath ? "tree-row sel" : "tree-row") + (folder && p.targetFolder === node.path ? " target" : "")}
                style={{ paddingLeft: 6 + depth * 16 }}
                onClick={act}
                onKeyDown={(e) => press(e, node, act)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setMenu({ node, x: e.clientX, y: e.clientY });
                }}
              >
                {folder ? (
                  <span className="tree-icon folder"><Svg><path d="M2 4h4l1.5 1.5H14V13H2z" /></Svg></span>
                ) : (
                  <span className="tree-icon"><Svg><path d="M4 2h6l3 3v9H4z" /><path d="M6 8h4M6 11h4" /></Svg></span>
                )}
                {renaming === node.path ? (
                  <NameInput
                    label="이름 바꾸기"
                    initial={node.name}
                    depth={0}
                    error={inlineError}
                    onSubmit={(n) => p.onRenameSubmit?.(node.path, n)}
                    onCancel={() => p.onRenameCancel?.()}
                  />
                ) : (
                  <span className="tree-name">{node.name}</span>
                )}
              </div>
              {creating && creating.parent === node.path && folder && createRow(depth + 1)}
            </Fragment>
          );
        })}
      </div>
      <button type="button" className="trash-row" disabled={!p.onTrash} onClick={p.onTrash}>
        <Svg size={14}><path d="M2.5 4.5h11l-1 9h-9z" /><path d="M6 4.5V3h4v1.5" /></Svg>
        <span>휴지통</span>
      </button>
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.node ? menuItems(menu.node) : rootItems} onClose={() => setMenu(null)} />}
    </aside>
  );
}
