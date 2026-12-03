import { useEffect } from "react";

export interface ContextItem { id: string; label: string; onSelect: () => void }

interface Props {
  x: number;
  y: number;
  items: ContextItem[];
  onClose: () => void;
}

/** 우클릭 메뉴. Escape·바깥 클릭·항목 선택으로 닫힌다. */
export function ContextMenu({ x, y, items, onClose }: Props) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const onDown = (e: MouseEvent) => {
      if (!(e.target as HTMLElement | null)?.closest?.(".context-menu")) onClose();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [onClose]);

  return (
    <div className="menu context-menu" role="menu" style={{ position: "fixed", left: x, top: y }}>
      {items.map((it) => (
        <button
          key={it.id}
          type="button"
          role="menuitem"
          className="menu-item"
          onClick={() => {
            onClose();
            it.onSelect();
          }}
        >
          {it.label}
        </button>
      ))}
    </div>
  );
}
