interface Props {
  /** 저장 상태 문구(예: "저장됨 · 방금 전"). */
  status: string;
  chars?: number;
}

export function StatusBar({ status, chars }: Props) {
  return (
    <footer className="statusbar">
      <span role="status">{status}</span>
      <span>
        이 PC에만 저장됨 · 외부 통신 없음{chars !== undefined && ` · ${chars.toLocaleString("ko-KR")}자`}
      </span>
    </footer>
  );
}
