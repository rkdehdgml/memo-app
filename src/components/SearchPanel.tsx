import { useEffect, useRef, useState } from "react";
import { api, errMessage, type SearchHit } from "../api";
import { trapTab } from "./trapTab";

interface Props {
  onOpen: (path: string) => void;
  onClose: () => void;
  /** 테스트에서 바꿔 끼운다. 기본은 Rust의 전체 검색. */
  search?: (query: string) => Promise<SearchHit[]>;
  delayMs?: number;
}

// 기본 검색 함수는 모듈에 하나만 둔다. 렌더마다 새로 만들면 effect가 결과가 도착할 때마다 검색을 다시 예약한다.
const defaultSearch = (q: string) => api.searchNotes(q);

/** 전체 검색 창(Ctrl+Shift+F). 입력이 멈춘 뒤 검색하고, 늦게 도착한 이전 결과는 버린다. */
export function SearchPanel({ onOpen, onClose, search = defaultSearch, delayMs = 250 }: Props) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);

  // 닫으면 열기 전에 있던 곳으로 포커스를 돌려준다.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    return () => before?.focus?.();
  }, []);

  useEffect(() => {
    const q = query.trim();
    if (q === "") {
      setHits(null);
      setError(null);
      return;
    }
    let stale = false;
    const t = setTimeout(() => {
      search(q).then(
        (h) => {
          if (stale) return;
          setError(null);
          setHits(h);
        },
        (e) => {
          if (stale) return;
          setHits(null);
          setError(errMessage(e));
        },
      );
    }, delayMs);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [query, search, delayMs]);

  const results = () => [...(box.current?.querySelectorAll<HTMLButtonElement>(".search-hit") ?? [])];

  const onKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    trapTab(e);
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const list = results();
      const at = list.indexOf(document.activeElement as HTMLButtonElement);
      const next = e.key === "ArrowDown" ? at + 1 : at - 1;
      if (e.key === "ArrowUp" && at <= 0) box.current?.querySelector<HTMLInputElement>("input")?.focus();
      else list[Math.min(next, list.length - 1)]?.focus();
      e.preventDefault();
    }
  };

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog search-panel" role="dialog" aria-modal="true" aria-label="전체 검색" ref={box} onKeyDown={onKeyDown}>
        <input
          autoFocus
          className="search-input"
          aria-label="검색어"
          placeholder="제목이나 내용으로 검색"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing && hits?.[0]) onOpen(hits[0].path);
          }}
        />
        {error && <p className="dialog-error" role="alert">{error}</p>}
        {hits && hits.length === 0 && <p className="dialog-empty">일치하는 메모가 없습니다.</p>}
        {hits && hits.length > 0 && (
          <ul className="search-hits" aria-label="검색 결과">
            {hits.map((h) => (
              <li key={h.path}>
                <button type="button" className="search-hit" onClick={() => onOpen(h.path)}>
                  <span className="hit-title">{h.title}</span>
                  <span className="hit-path">{h.path.replace(/\.note\.json$/, "")}</span>
                  {h.snippet && <span className="hit-snippet">{h.snippet}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
