import { useEffect, useRef, useState } from "react";
import { MENUS } from "../menuItems";

interface Props {
  /** 메뉴 항목 id → 실행 함수. 없는 항목은 비활성으로 보인다. */
  handlers: Record<string, () => void>;
}

export function MenuBar({ handlers }: Props) {
  const [open, setOpen] = useState<number | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  const focusFirst = useRef(false); // 키보드로 열었을 때 첫 항목으로 포커스를 옮길 표시

  useEffect(() => {
    if (open === null) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(null);
    const onDown = (e: MouseEvent) => {
      if (!bar.current?.contains(e.target as Node)) setOpen(null);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [open]);

  useEffect(() => {
    if (open === null || !focusFirst.current) return;
    focusFirst.current = false;
    bar.current?.querySelector<HTMLButtonElement>(".menu .menu-item:not(:disabled)")?.focus();
  }, [open]);

  const tops = () => [...(bar.current?.querySelectorAll<HTMLButtonElement>(".menu-top") ?? [])];

  // 키보드: ←→ 메뉴 이동, ↓ 열기/항목 이동, ↑ 항목 이동, Esc 닫고 메뉴 버튼으로 포커스 복귀.
  const onKeyDown = (e: React.KeyboardEvent) => {
    const t = e.target as HTMLElement;
    const all = tops();
    const cur = open ?? all.indexOf(t as HTMLButtonElement);
    if (cur < 0) return;
    const go = (n: number) => {
      const i = (n + all.length) % all.length;
      all[i].focus();
      if (open !== null) {
        focusFirst.current = t.classList.contains("menu-item");
        setOpen(i);
      }
    };
    if (e.key === "ArrowRight") go(cur + 1);
    else if (e.key === "ArrowLeft") go(cur - 1);
    else if (e.key === "Escape") {
      setOpen(null);
      all[cur].focus();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (open === null) {
        focusFirst.current = true;
        setOpen(cur);
      } else {
        const items = [...(bar.current?.querySelectorAll<HTMLButtonElement>(".menu .menu-item:not(:disabled)") ?? [])];
        const at = items.indexOf(t as HTMLButtonElement);
        const step = e.key === "ArrowDown" ? 1 : -1;
        items[(at + step + items.length) % items.length]?.focus();
      }
    } else return;
    e.preventDefault();
  };

  return (
    // mousedown 기본 동작을 막아 메뉴를 눌러도 편집기의 포커스·선택이 유지된다(잘라내기·복사가 동작하도록).
    <div className="menubar" role="menubar" ref={bar} onKeyDown={onKeyDown} onMouseDown={(e) => e.preventDefault()}>
      {MENUS.map((m, i) => (
        <div className="menu-wrap" key={m.label}>
          <button
            type="button"
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={open === i}
            className={open === i ? "menu-top on" : "menu-top"}
            onClick={() => setOpen(open === i ? null : i)}
            onMouseEnter={() => open !== null && setOpen(i)}
          >
            {m.label}
          </button>
          {open === i && (
            <div className="menu" role="menu" aria-label={m.label}>
              {m.items.map((it, k) =>
                it === "-" ? (
                  <div className="menu-sep" role="separator" key={k} />
                ) : (
                  <button
                    type="button"
                    role="menuitem"
                    className="menu-item"
                    key={it.id}
                    disabled={!handlers[it.id]}
                    onClick={() => {
                      setOpen(null);
                      handlers[it.id]?.();
                    }}
                  >
                    <span>{it.label}</span>
                    {it.shortcut && <span className="menu-key">{it.shortcut}</span>}
                  </button>
                ),
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
