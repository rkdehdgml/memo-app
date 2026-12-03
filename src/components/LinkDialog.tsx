import { useEffect, useRef, useState } from "react";
import { isSafeLink } from "../editor/extensions";
import { trapTab } from "./trapTab";

interface Props {
  /** 이미 걸린 링크 주소(없으면 빈 문자열). */
  initial: string;
  onApply: (href: string) => void;
  onRemove: () => void;
  onClose: () => void;
}

/** 링크 주소 입력 창. 웹 주소·메일만 받는다(편집기 확장의 검사와 같은 규칙). 모달이므로 Tab은 창 안에서만 돈다. */
export function LinkDialog({ initial, onApply, onRemove, onClose }: Props) {
  const [href, setHref] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  const apply = () => {
    const v = href.trim();
    if (!isSafeLink(v)) return setError("올바른 http://, https://, mailto: 주소만 쓸 수 있습니다(공백이나 줄바꿈은 넣을 수 없습니다).");
    onApply(v);
  };

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="dialog link-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="링크"
        onKeyDown={(e) => (e.key === "Escape" ? (e.preventDefault(), onClose()) : trapTab(e))}
      >
        <div className="dialog-head"><h2>링크</h2></div>
        <form className="dialog-body" onSubmit={(e) => (e.preventDefault(), apply())}>
          <label>
            주소
            <input ref={input} value={href} onChange={(e) => { setHref(e.target.value); setError(null); }} placeholder="https://" />
          </label>
          {error && <p role="alert" className="dialog-error">{error}</p>}
          <div className="dialog-actions">
            {initial && <button type="button" onClick={onRemove}>링크 제거</button>}
            <button type="button" onClick={onClose}>취소</button>
            <button type="submit" className="primary">적용</button>
          </div>
        </form>
      </div>
    </div>
  );
}
