import { GRID, TABLE_ICONS } from "../editor/TableToolbar";
import { MENUS } from "../menuItems";

// 메모 앱 전용 아이콘(16×16, 선 굵기 1.4, currentColor). 문자형(H1·B·I·U)은 글자 자체가 아이콘이다.
const S = 'fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"';
const T = (t: string, extra = "") => `<text x="8" y="12.5" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor" font-family="Segoe UI, Malgun Gothic, sans-serif" ${extra}>${t}</text>`;
const H = (n: number) => T(`H<tspan font-size="7" dy="1.5">${n}</tspan>`, 'font-size="11"');
const LINES = (xs: number[][]) => `<path ${S} d="${xs.map(([a, b], i) => `M${a} ${3 + i * 3.5}h${b - a}`).join("")}"/>`;

const ICONS: Record<string, string> = {
  "fmt.h1": H(1),
  "fmt.h2": H(2),
  "fmt.h3": H(3),
  "fmt.bold": T("B"),
  "fmt.italic": T("I", 'font-style="italic" font-family="Georgia, serif"'),
  "fmt.underline": T("U", 'y="11"') + `<path ${S} d="M3.5 14h9"/>`,
  "fmt.highlight": `<path ${S} d="M3 11.5l6.5-6.5 2.5 2.5-6.5 6.5H3z"/><path ${S} d="M2 15h12" stroke-width="2.2" opacity=".45"/>`,
  "fmt.link": `<path ${S} d="M6.8 9.2a2.4 2.4 0 0 0 3.4 0l2-2a2.4 2.4 0 0 0-3.4-3.4l-.9.9M9.2 6.8a2.4 2.4 0 0 0-3.4 0l-2 2a2.4 2.4 0 0 0 3.4 3.4l.9-.9"/>`,
  "fmt.alignLeft": LINES([[2, 14], [2, 9], [2, 14], [2, 9]]),
  "fmt.alignCenter": LINES([[2, 14], [4.5, 11.5], [2, 14], [4.5, 11.5]]),
  "fmt.alignRight": LINES([[2, 14], [7, 14], [2, 14], [7, 14]]),
  "fmt.alignJustify": LINES([[2, 14], [2, 14], [2, 14], [2, 14]]),
  "fmt.bullet": `<g fill="currentColor"><circle cx="3" cy="4" r="1.1"/><circle cx="3" cy="8" r="1.1"/><circle cx="3" cy="12" r="1.1"/></g><path ${S} d="M6.5 4h7M6.5 8h7M6.5 12h7"/>`,
  "fmt.todo": `<rect ${S} x="2" y="2" width="4.5" height="4.5" rx=".8"/><path ${S} d="M3.1 4.3l1 1 1.5-2"/><path ${S} d="M9 4.3h5"/><rect ${S} x="2" y="9.5" width="4.5" height="4.5" rx=".8"/><path ${S} d="M9 11.8h5"/>`,
  "fmt.table": GRID + `<path ${S} d="M1.5 7h9M6 2.5v9"/><path ${S} d="M13 9v5M10.5 11.5h5"/>`,
  "fmt.table.addRow": GRID + TABLE_ICONS["행 추가"],
  "fmt.table.addCol": GRID + TABLE_ICONS["열 추가"],
  "fmt.table.delRow": GRID + TABLE_ICONS["행 삭제"],
  "fmt.table.delCol": GRID + TABLE_ICONS["열 삭제"],
  "fmt.table.delete": TABLE_ICONS["표 삭제"],
};

const GROUPS: string[][] = [
  ["fmt.h1", "fmt.h2", "fmt.h3"],
  ["fmt.bold", "fmt.italic", "fmt.underline", "fmt.highlight", "fmt.link"],
  ["fmt.alignLeft", "fmt.alignCenter", "fmt.alignRight", "fmt.alignJustify"],
  ["fmt.bullet", "fmt.todo"],
  ["fmt.table", "fmt.table.addRow", "fmt.table.addCol", "fmt.table.delRow", "fmt.table.delCol", "fmt.table.delete"],
];

const ENTRIES = new Map(
  MENUS.flatMap((m) => m.items).flatMap((it) => (it === "-" ? [] : [[it.id, it] as const])),
);

/** 서식 메뉴의 항목을 아이콘으로 바로 누르는 줄. 같은 핸들러를 쓰며, 편집할 메모가 없으면 비활성이다. */
export function FormatToolbar({ handlers, hidden = false, onToggle }: { handlers: Record<string, () => void>; hidden?: boolean; onToggle?: () => void }) {
  if (hidden) {
    return (
      <div className="format-toolbar collapsed">
        <button type="button" className="fmt-btn" aria-label="서식 줄 펼치기" title="서식 줄 펼치기" aria-expanded={false} onMouseDown={(e) => e.preventDefault()} onClick={onToggle}>
          <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 6l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
      </div>
    );
  }
  return (
    <div className="format-toolbar" role="toolbar" aria-label="서식">
      {GROUPS.map((g, gi) => (
        <div className="fmt-group" key={gi} role="group">
          {g.map((id) => {
            const it = ENTRIES.get(id);
            if (!it) return null;
            const tip = it.shortcut ? `${it.label} (${it.shortcut})` : it.label;
            return (
              <button
                key={id}
                type="button"
                className={id === "fmt.table.delete" ? "fmt-btn danger" : "fmt-btn"}
                aria-label={it.label}
                title={tip}
                disabled={!handlers[id]}
                onMouseDown={(e) => e.preventDefault()} // 편집기의 선택(커서)을 유지한다
                onClick={() => handlers[id]?.()}
              >
                <svg width="18" height="18" viewBox="0 0 16 16" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICONS[id] }} />
              </button>
            );
          })}
        </div>
      ))}
      <button type="button" className="fmt-btn fmt-fold" aria-label="서식 줄 접기" title="서식 줄 접기" aria-expanded onMouseDown={(e) => e.preventDefault()} onClick={onToggle}>
        <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 10l5-5 5 5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
    </div>
  );
}
