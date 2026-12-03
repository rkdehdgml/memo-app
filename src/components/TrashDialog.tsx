import { useCallback, useEffect, useRef, useState } from "react";
import { api, errMessage, type TrashItem } from "../api";
import { trapTab } from "./trapTab";

interface Props {
  onClose: () => void;
  /** 복원이 끝났을 때(목록을 다시 읽도록 알린다). 복원된 새 경로를 준다. */
  onRestored: (path: string) => void;
}

const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("ko-KR");
};

/** 휴지통 창: 복원, 그리고 확인을 거친 영구 삭제. 영구 삭제는 휴지통 항목만 대상이다. */
export function TrashDialog({ onClose, onRestored }: Props) {
  const [items, setItems] = useState<TrashItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      setItems(await api.listTrash());
    } catch (e) {
      setError(errMessage(e));
    }
  }, []);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus(); // 열면 포커스를 창 안으로 옮겨 Esc가 바로 동작하게 한다
    void load();
    return () => before?.focus?.();
  }, [load]);

  const run = async (job: () => Promise<void>) => {
    if (busy) return; // 연타로 같은 항목에 두 번 보내지 않는다
    setBusy(true);
    setError(null);
    try {
      await job();
      setConfirming(null);
    } catch (e) {
      setError(errMessage(e));
    } finally {
      setBusy(false);
    }
    await load();
  };

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={box}
        tabIndex={-1}
        className="dialog trash-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="휴지통"
        onKeyDown={(e) => (e.key === "Escape" ? (e.preventDefault(), confirming ? setConfirming(null) : onClose()) : trapTab(e))}
      >
        <div className="dialog-head">
          <h2>휴지통</h2>
          <button type="button" className="icon-btn" aria-label="닫기" onClick={onClose}>✕</button>
        </div>
        {error && <p className="dialog-error" role="alert">{error}</p>}
        {items && items.length === 0 && <p className="dialog-empty">휴지통이 비어 있습니다.</p>}
        <ul className="trash-list">
          {(items ?? []).map((it) => (
            <li key={it.id} className="trash-row">
              <div className="trash-info">
                <span className="trash-name">{it.name.replace(/\.note\.json$/, "")}</span>
                <span className="trash-meta">{it.original.replace(/\.note\.json$/, "")} · {when(it.deletedAt)}</span>
              </div>
              {confirming === it.id ? (
                <div className="trash-confirm" role="group" aria-label={`${it.name} 영구 삭제 확인`}>
                  <span>되돌릴 수 없습니다. 영구 삭제할까요?</span>
                  <button type="button" className="danger" disabled={busy} onClick={() => run(() => api.purgeTrash(it.id))}>영구 삭제 확인</button>
                  <button type="button" autoFocus onClick={() => setConfirming(null)}>취소</button>
                </div>
              ) : (
                <div className="trash-actions">
                  <button type="button" disabled={busy} onClick={() => run(async () => onRestored(await api.restoreTrash(it.id)))}>복원</button>
                  <button type="button" disabled={busy} onClick={() => setConfirming(it.id)}>영구 삭제</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
