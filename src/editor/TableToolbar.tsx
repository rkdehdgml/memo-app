import type { Editor } from "@tiptap/core";
import { useEffect, useState } from "react";

const BUTTONS: { label: string; run: (e: Editor) => void; danger?: boolean }[] = [
  { label: "행 추가", run: (e) => void e.chain().focus().addRowAfter().run() },
  { label: "열 추가", run: (e) => void e.chain().focus().addColumnAfter().run() },
  { label: "행 삭제", run: (e) => void e.chain().focus().deleteRow().run() },
  { label: "열 삭제", run: (e) => void e.chain().focus().deleteColumn().run() },
  { label: "표 삭제", run: (e) => void e.chain().focus().deleteTable().run(), danger: true },
];

export const TABLE_ICONS: Record<string, string> = {
  "행 추가": '<path d="M1.5 6.5h9M6 2.5v9" stroke="none"/><path d="M1.5 7h9" stroke="currentColor" stroke-width="1.2"/><path d="M13 9v5M10.5 11.5h5" stroke="currentColor" stroke-width="1.4"/>',
  "열 추가": '<path d="M6 2.5v9" stroke="currentColor" stroke-width="1.2"/><path d="M13 9v5M10.5 11.5h5" stroke="currentColor" stroke-width="1.4"/>',
  "행 삭제": '<path d="M1.5 7h9" stroke="currentColor" stroke-width="1.2"/><path d="M10.5 11.5h5" stroke="currentColor" stroke-width="1.4"/>',
  "열 삭제": '<path d="M6 2.5v9" stroke="currentColor" stroke-width="1.2"/><path d="M10.5 11.5h5" stroke="currentColor" stroke-width="1.4"/>',
  "표 삭제": '<path d="M4 4l7 7M11 4l-7 7" stroke="currentColor" stroke-width="1.4"/>',
};
export const GRID = '<rect x="1.5" y="2.5" width="9" height="9" rx="1" fill="none" stroke="currentColor" stroke-width="1.2"/>';

/** 커서가 표 안에 있으면 그 표 위에 띄우는 도구줄. 위치를 못 구하면 숨긴다. */
function tablePos(editor: Editor): { left: number; top: number } | null {
  if (editor.isDestroyed || !editor.isActive("table")) return null;
  try {
    const { $from } = editor.state.selection;
    for (let d = $from.depth; d > 0; d--) {
      if ($from.node(d).type.name !== "table") continue;
      const dom = editor.view.nodeDOM($from.before(d));
      if (!(dom instanceof HTMLElement)) return null;
      const r = dom.getBoundingClientRect();
      const page = editor.view.dom.closest(".page")?.getBoundingClientRect();
      const H = 38;
      const left = Math.max(r.left, 8);
      if (!page || page.height <= 0) return { left, top: Math.max(r.top - H, 4) }; // 영역 크기를 못 구하면 표 위
      if (r.bottom < page.top || r.top > page.bottom) return null; // 표가 화면 밖
      if (r.top - H >= page.top) return { left, top: r.top - H }; // 표 위에 자리가 있다
      if (r.bottom + 4 + H <= page.bottom) return { left, top: r.bottom + 4 }; // 없으면 표 아래
      return null; // 어느 쪽에도 없으면 셀을 가리지 않게 숨긴다(서식 메뉴의 표 항목으로 편집)
    }
  } catch {
    /* 편집기 해제 중 등 */
  }
  return null;
}

export function TableToolbar({ editor }: { editor: Editor }) {
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useEffect(() => {
    const update = () => setPos((cur) => {
      const next = tablePos(editor);
      return cur && next && cur.left === next.left && cur.top === next.top ? cur : next;
    });
    update();
    editor.on("transaction", update);
    window.addEventListener("resize", update);
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update); // 사이드바 접기 등 본문 폭 변화
    ro?.observe(editor.view.dom);
    window.addEventListener("scroll", update, true);
    return () => {
      editor.off("transaction", update);
      window.removeEventListener("resize", update);
      ro?.disconnect();
      window.removeEventListener("scroll", update, true);
    };
  }, [editor]);
  if (!pos) return null;
  return (
    <div className="table-toolbar" role="toolbar" aria-label="표 편집" style={{ left: pos.left, top: pos.top }}>
      {BUTTONS.map((b) => (
        <button
          key={b.label}
          type="button"
          aria-label={b.label}
          title={b.label}
          className={b.danger ? "table-btn danger" : "table-btn"}
          onMouseDown={(e) => e.preventDefault()} // 편집기의 선택(커서 위치)을 유지한다
          onClick={() => b.run(editor)}
        >
          <svg width="18" height="18" viewBox="0 0 16 16" aria-hidden="true" dangerouslySetInnerHTML={{ __html: (b.danger ? "" : GRID) + TABLE_ICONS[b.label] }} />
        </button>
      ))}
    </div>
  );
}
