import { useEffect, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { getVersion } from "@tauri-apps/api/app";
import { api, errMessage, type BackupItem, type ModeName, type Settings, type ThemeName } from "../api";
import { FONT_CHOICES, SYSTEM_FONT } from "../fontChoices";
import { MENUS } from "../menuItems";
import { THEMES } from "../theme/tokens";
import { trapTab } from "./trapTab";

export type SettingsTab = "location" | "look" | "backup" | "start" | "keys" | "about";
const TABS: { id: SettingsTab; label: string }[] = [
  { id: "location", label: "저장 위치" },
  { id: "look", label: "화면" },
  { id: "backup", label: "백업" },
  { id: "start", label: "시작과 트레이" },
  { id: "keys", label: "단축키" },
  { id: "about", label: "정보" },
];
const THEME_LABELS: Record<ThemeName, string> = { paper: "크림 종이", ruled: "줄노트", grid: "모눈 방안지", plain: "흰 종이(에디트플러스)" };
const MODE_LABELS: Record<ModeName, string> = { light: "라이트", dark: "다크", system: "시스템" };

interface Props {
  settings: Settings;
  onPatch: (p: Partial<Settings> | ((s: Settings) => Partial<Settings>)) => void;
  onChangeDir: (dir: string) => Promise<void>;
  onAutostart: (on: boolean) => Promise<void>;
  onRestore: (id: string) => Promise<void>;
  onClose: () => void;
  initialTab?: SettingsTab;
  /** 테스트에서 바꿔 끼운다. 기본은 폴더 선택 대화상자. */
  pickDir?: () => Promise<string | null>;
}

const defaultPick = async () => {
  const r = await open({ directory: true, multiple: false, title: "메모를 저장할 폴더 선택" });
  return typeof r === "string" ? r : null;
};

const SHORTCUTS = MENUS.flatMap((m) => m.items.filter((i) => i !== "-" && i.shortcut).map((i) => i as { label: string; shortcut: string }));

export function SettingsDialog({ settings, onPatch, onChangeDir, onAutostart, onRestore, onClose, initialTab = "location", pickDir = defaultPick }: Props) {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [backups, setBackups] = useState<BackupItem[] | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [version, setVersion] = useState("");
  const tablist = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus(); // 열면 포커스를 창 안으로 옮겨 Esc가 바로 동작하게 한다
    return () => before?.focus?.();
  }, []);

  useEffect(() => {
    if (tab !== "backup") return;
    let gone = false;
    api.listBackups().then(
      (b) => !gone && setBackups(b),
      (e) => !gone && setError(errMessage(e)),
    );
    return () => {
      gone = true;
    };
  }, [tab]);

  useEffect(() => {
    getVersion().then(setVersion, () => setVersion(""));
  }, []);

  /** 오래 걸리는 동작을 한 번에 하나만 돌리고, 실패를 이 창 안에 보인다. */
  const run = async (job: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await job();
    } catch (e) {
      setError(errMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const go = (to: SettingsTab) => {
    setTab(to);
    setError(null);
    setConfirm(null);
    requestAnimationFrame(() => tablist.current?.querySelector<HTMLElement>(`[data-tab="${to}"]`)?.focus());
  };

  const onTabKey = (e: React.KeyboardEvent) => {
    const i = TABS.findIndex((t) => t.id === tab);
    const to = e.key === "ArrowDown" ? i + 1 : e.key === "ArrowUp" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? TABS.length - 1 : null;
    if (to === null) return;
    e.preventDefault();
    go(TABS[(to + TABS.length) % TABS.length].id);
  };

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={box}
        tabIndex={-1}
        className="dialog settings"
        role="dialog"
        aria-modal="true"
        aria-label="설정"
        onKeyDown={(e) => (e.key === "Escape" ? (e.preventDefault(), confirm ? setConfirm(null) : onClose()) : trapTab(e))}
      >
        <div className="settings-nav" role="tablist" aria-label="설정 항목" aria-orientation="vertical" ref={tablist} onKeyDown={onTabKey}>
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              data-tab={t.id}
              id={`set-tab-${t.id}`}
              aria-selected={tab === t.id}
              aria-controls="set-panel"
              tabIndex={tab === t.id ? 0 : -1}
              className={tab === t.id ? "set-tab on" : "set-tab"}
              onClick={() => go(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="settings-body" role="tabpanel" id="set-panel" aria-labelledby={`set-tab-${tab}`}>
          {error && <p className="dialog-error" role="alert">{error}</p>}

          {tab === "location" && (
            <section>
              <h2>저장 위치</h2>
              <p className="set-path" title={settings.notesDir}>{settings.notesDir}</p>
              <p className="set-note">저장 위치를 바꾸면 지금 메모를 새 폴더로 복사합니다. 옛 폴더는 그대로 남습니다.</p>
              <div className="set-row">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      const dir = await pickDir();
                      if (dir) await onChangeDir(dir);
                    })
                  }
                >
                  변경…
                </button>
                <button type="button" disabled={busy} onClick={() => run(() => api.openNotesDir())}>폴더 열기</button>
              </div>
            </section>
          )}

          {tab === "look" && (
            <section>
              <h2>화면</h2>
              <div role="radiogroup" aria-label="테마" className="theme-cards">
                {(Object.keys(THEMES) as ThemeName[]).map((name) => {
                  const p = THEMES[name].light;
                  return (
                    <button
                      key={name}
                      type="button"
                      role="radio"
                      aria-checked={settings.theme === name}
                      className={settings.theme === name ? "theme-card on" : "theme-card"}
                      style={{ background: p.paper, color: p.ink, borderColor: settings.theme === name ? p.accent : p.line }}
                      onClick={() => onPatch({ theme: name })}
                    >
                      <span className="theme-sample" aria-hidden="true" style={{ backgroundImage: p.pattern, backgroundSize: p.patternSize }}>가나다 Abc</span>
                      <span>{THEME_LABELS[name]}</span>
                    </button>
                  );
                })}
              </div>
              <div role="radiogroup" aria-label="모드" className="set-row">
                {(Object.keys(MODE_LABELS) as ModeName[]).map((m) => (
                  <button key={m} type="button" role="radio" aria-checked={settings.mode === m} className={settings.mode === m ? "chip on" : "chip"} onClick={() => onPatch({ mode: m })}>
                    {MODE_LABELS[m]}
                  </button>
                ))}
              </div>
              <label className="set-row">
                <span>글꼴</span>
                <select aria-label="글꼴" value={settings.fontFamily ?? ""} onChange={(e) => onPatch({ fontFamily: e.target.value })}>
                  <option value="">테마 기본</option>
                  <option value={SYSTEM_FONT}>시스템 글꼴</option>
                  {FONT_CHOICES.map((f) => (
                    <option key={f.id} value={f.id} style={{ fontFamily: `"${f.family}"` }}>{f.label}</option>
                  ))}
                </select>
              </label>
              <label className="set-row">
                <span>글자 크기 {settings.fontSize}px</span>
                <input type="range" aria-label="글자 크기" min={14} max={22} step={1} value={settings.fontSize} onChange={(e) => onPatch({ fontSize: Number(e.target.value) })} />
              </label>
            </section>
          )}

          {tab === "backup" && (
            <section>
              <h2>백업</h2>
              <p className="set-note">하루에 한 번 자동으로 만들고 최근 7개만 남깁니다. 되돌리면 지금 메모는 저장 폴더의 <code>.before-restore-…</code> 폴더에 보관됩니다.</p>
              {backups && (
                <p>{backups.length > 0 ? `마지막 백업: ${backups[0].date}` : "아직 백업이 없습니다."}</p>
              )}
              <ul className="trash-list">
                {(backups ?? []).map((b) => (
                  <li key={b.id} className="trash-row">
                    <span className="trash-name">{b.date}</span>
                    {confirm === b.id ? (
                      <div className="trash-confirm" role="group" aria-label={`${b.date} 복원 확인`}>
                        <span>열린 탭이 모두 닫힙니다. 복원할까요?</span>
                        <button
                          type="button"
                          className="danger"
                          disabled={busy}
                          onClick={() =>
                            run(async () => {
                              await onRestore(b.id);
                              setConfirm(null);
                            })
                          }
                        >
                          복원 확인
                        </button>
                        <button type="button" autoFocus onClick={() => setConfirm(null)}>취소</button>
                      </div>
                    ) : (
                      <button type="button" disabled={busy} onClick={() => setConfirm(b.id)}>복원…</button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {tab === "start" && (
            <section>
              <h2>시작과 트레이</h2>
              <label className="set-check">
                <input type="checkbox" checked={settings.closeToTray} onChange={(e) => onPatch({ closeToTray: e.target.checked })} />
                <span>창을 닫으면 트레이로 숨기기</span>
              </label>
              <label className="set-check">
                <input type="checkbox" checked={settings.autostart} disabled={busy} onChange={(e) => run(() => onAutostart(e.target.checked))} />
                <span>Windows를 시작할 때 자동으로 실행</span>
              </label>
              <p className="set-note">자동 시작은 창 없이 트레이에서 시작합니다. 기본은 꺼짐입니다.</p>
            </section>
          )}

          {tab === "keys" && (
            <section>
              <h2>단축키</h2>
              <table className="keys-table">
                <tbody>
                  {SHORTCUTS.map((s) => (
                    <tr key={s.label}>
                      <td>{s.label}</td>
                      <td className="menu-key">{s.shortcut}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          {tab === "about" && (
            <section>
              <h2>노트 정보</h2>
              <p>노트 {version && `v${version}`}</p>
              <p className="set-note">모든 메모는 이 PC에만 저장되며, 네트워크로 전송하지 않습니다.</p>
            </section>
          )}
        </div>
        <button type="button" className="icon-btn settings-close" aria-label="닫기" onClick={onClose}>✕</button>
      </div>
    </div>
  );
}
