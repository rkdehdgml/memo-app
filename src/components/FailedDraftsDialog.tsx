import { save } from "@tauri-apps/plugin-dialog";
import { useEffect, useRef, useState } from "react";
import { api, errMessage } from "../api";
import { clearFailed, clearFailedIf, listFailed, pathOfDraft, peekFailed, recovering } from "../editor/drafts";
import { docToMarkdown } from "../markdown";
import { parentOf, titleOf } from "../tree";
import { trapTab } from "./trapTab";

const SUFFIX = " (복구)";
/** 이름 제한(UTF-16 200단위) 안에서 접미사를 붙인다. 짝 문자(이모지)는 반으로 자르지 않는다. */
const recoveryName = (title: string) => title.slice(0, 200 - SUFFIX.length).replace(/[\ud800-\udbff]$/, "").trimEnd() + SUFFIX;

/** 읽기 좋은 마크다운 뒤에 원본(JSON)을 주석으로 붙인다. 그렇게 만들 수 없거나 너무 크면 원본 JSON만 쓴다. */
function draftFile(doc: unknown) {
  // 내보내기에서 덮어쓸 수 있는 상한(50MiB). 넘으면 크기를 늘리지 않는 원본 그대로 쓴다.
  const fits = (v: string) => new TextEncoder().encode(v).length <= 50 * 1024 * 1024;
  try {
    // "-->"만 이스케이프해 본문의 "-->"가 주석을 끝내지 못하게 한다(JSON으로 읽으면 같은 값).
    const text = `${docToMarkdown(doc)}\n<!-- note-doc\n${JSON.stringify(doc).replace(/-->/g, "--\\u003e")}\n-->\n`;
    if (fits(text)) return text;
  } catch {
    /* 변환 실패·문자열 길이 한도 초과: 원본만 저장한다 */
  }
  return JSON.stringify(doc);
}

interface Props {
  onClose: () => void;
  /** 새 메모로 복구했을 때(목록을 다시 읽도록 알린다). 새 메모의 경로를 준다. */
  onRecovered: (path: string) => void;
}

/**
 * 저장하지 못한 입력(저장이 계속 실패해 탭을 닫은 메모의 초안)을 보여 주고, 새 메모로 복구하거나 확인 후 버리게 한다.
 * 원본 메모가 지워졌거나 읽을 수 없어도 초안은 여기서 꺼낼 수 있다.
 */
export function FailedDraftsDialog({ onClose, onRecovered }: Props) {
  const [paths, setPaths] = useState<string[]>(() => listFailed());
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus(); // 열면 포커스를 창 안으로 옮겨 Esc가 바로 동작하게 한다
    return () => before?.focus?.();
  }, []);

  const refresh = () => setPaths(listFailed());

  const recover = async (path: string) => {
    if (busy || recovering.has(path)) return;
    const entry = peekFailed(path);
    if (!entry) return refresh();
    recovering.add(path);
    setBusy(true);
    setError(null);
    try {
      const name = recoveryName(titleOf(pathOfDraft(path)));
      // 원래 폴더가 없어졌으면 최상위에 만든다.
      const created = await api.createNote(parentOf(pathOfDraft(path)), name, entry.doc).catch((e) => {
        if (errMessage(e) !== "항목을 찾을 수 없습니다") throw e; // 원래 폴더가 없을 때만 최상위에 만든다
        return api.createNote("", name, entry.doc);
      });
      clearFailedIf(path, entry.doc); // 새 메모에 쓴 뒤에만, 그동안 더 새 초안이 없을 때만 지운다
      refresh();
      onRecovered(created);
    } catch (e) {
      setError(errMessage(e));
    } finally {
      recovering.delete(path);
      setBusy(false);
    }
  };

  /** 메모 저장소에 쓸 수 없을 때(읽기 전용·공간 부족)를 위해 다른 곳에 마크다운 파일로 꺼낸다. */
  const saveAsFile = async (path: string) => {
    const entry = peekFailed(path);
    if (busy || !entry) return;
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      const dest = await save({ title: "입력을 파일로 저장", defaultPath: `${titleOf(pathOfDraft(path))}.md`, filters: [{ name: "마크다운", extensions: ["md"] }] });
      if (!dest) return;
      if ((await api.exportText(dest, draftFile(entry.doc), null)) !== null) return setError("이미 있는 파일입니다. 다른 이름으로 저장하세요.");
      setSaved(`${dest} 에 파일로 저장했습니다. 확인한 뒤 필요 없으면 "버리기"를 누르세요.`);
    } catch (e) {
      setError(errMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const discard = (path: string) => {
    clearFailed(path);
    setConfirming(null);
    refresh();
  };

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={box}
        tabIndex={-1}
        className="dialog trash-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="저장하지 못한 입력"
        onKeyDown={(e) => (e.key === "Escape" ? (e.preventDefault(), confirming ? setConfirming(null) : onClose()) : trapTab(e))}
      >
        <div className="dialog-head">
          <h2>저장하지 못한 입력</h2>
          <button type="button" className="icon-btn" aria-label="닫기" onClick={onClose}>✕</button>
        </div>
        <p className="dialog-note">저장이 실패한 채 닫은 메모의 입력입니다. 새 메모로 복구하세요. 저장소에 쓸 수 없으면 파일로 저장할 수 있습니다(마크다운 뒤에 원본이 함께 담기며, 초안은 버리기 전까지 남습니다).</p>
        {error && <p className="dialog-error" role="alert">{error}</p>}
        {saved && <p className="dialog-note" role="status">{saved}</p>}
        {paths.length === 0 && <p className="dialog-empty">저장하지 못한 입력이 없습니다.</p>}
        <ul className="trash-list">
          {paths.map((p) => (
            <li key={p} className="trash-row">
              <div className="trash-info">
                <span className="trash-name">{pathOfDraft(p)}</span>
              </div>
              {confirming === p ? (
                <div className="trash-confirm" role="group" aria-label={`${pathOfDraft(p)} 버리기 확인`}>
                  <span>되돌릴 수 없습니다. 버릴까요?</span>
                  <button type="button" className="danger" onClick={() => discard(p)}>버리기 확인</button>
                  <button type="button" autoFocus onClick={() => setConfirming(null)}>취소</button>
                </div>
              ) : (
                <div className="trash-actions">
                  <button type="button" disabled={busy} onClick={() => void recover(p)}>새 메모로 복구</button>
                  <button type="button" disabled={busy} onClick={() => void saveAsFile(p)}>파일로 저장</button>
                  <button type="button" disabled={busy} onClick={() => setConfirming(p)}>버리기</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
