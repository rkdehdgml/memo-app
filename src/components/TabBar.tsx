export interface Tab { path: string; title: string }

interface Props {
  tabs: Tab[];
  active: string | null;
  onSelect: (path: string) => void;
  onClose: (path: string) => void;
  onNew?: () => void;
}

/** 탭 버튼과 본문(tabpanel)을 잇는 id. 경로의 특수문자는 인코딩한다. */
export const tabId = (path: string) => `tab-${encodeURIComponent(path)}`;
export const PANEL_ID = "note-panel";

export function TabBar({ tabs, active, onSelect, onClose, onNew }: Props) {
  // ←/→/Home/End로 탭을 옮기면 곧바로 그 탭을 연다(자동 활성화).
  const onKeyDown = (e: React.KeyboardEvent) => {
    const i = tabs.findIndex((t) => t.path === active);
    const to = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : null;
    if (to === null || i < 0 || e.target !== e.currentTarget.querySelector(`[id="${tabId(tabs[i].path)}"]`)) return;
    e.preventDefault();
    const next = tabs[(to + tabs.length) % tabs.length];
    onSelect(next.path);
    requestAnimationFrame(() => document.getElementById(tabId(next.path))?.focus());
  };

  return (
    <div className="tabbar" role="tablist" aria-label="열린 메모" onKeyDown={onKeyDown}>
      {tabs.map((t) => (
        <div className={t.path === active ? "tab on" : "tab"} key={t.path}>
          <button type="button" role="tab" id={tabId(t.path)} aria-controls={PANEL_ID} tabIndex={t.path === active ? 0 : -1} aria-selected={t.path === active} className="tab-title" title={t.title} onClick={() => onSelect(t.path)}>
            {t.title}
          </button>
          <button type="button" className="tab-close" aria-label={`${t.title} 닫기`} onClick={() => onClose(t.path)}>
            <svg aria-hidden="true" width="10" height="10" viewBox="0 0 10 10" stroke="currentColor" strokeWidth="1.3">
              <path d="M1.5 1.5l7 7M8.5 1.5l-7 7" />
            </svg>
          </button>
        </div>
      ))}
      <button type="button" className="tab-new" aria-label="새 탭" disabled={!onNew} onClick={onNew}>
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" stroke="currentColor" strokeWidth="1.4">
          <path d="M7 2v10M2 7h10" />
        </svg>
      </button>
    </div>
  );
}
