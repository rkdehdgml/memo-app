import { trapTab } from "./trapTab";

interface Props {
  path: string;
  onConfirm: () => void;
  onCancel: () => void;
}

/** 내보낼 곳에 이미 파일이 있을 때, 덮어쓰기 전에 앱이 직접 확인한다(저장 대화상자의 확인 여부는 알 수 없다). */
export function ConfirmOverwrite({ path, onConfirm, onCancel }: Props) {
  return (
    <div className="overlay">
      <div
        className="dialog link-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-label="덮어쓰기 확인"
        onKeyDown={(e) => (e.key === "Escape" ? (e.preventDefault(), onCancel()) : trapTab(e))}
      >
        <div className="dialog-head"><h2>덮어쓰기 확인</h2></div>
        <p className="dialog-note">이미 있는 파일을 덮어씁니다: {path}</p>
        <div className="dialog-actions">
          <button type="button" autoFocus onClick={onCancel}>취소</button>
          <button type="button" className="danger" onClick={onConfirm}>덮어쓰기</button>
        </div>
      </div>
    </div>
  );
}
