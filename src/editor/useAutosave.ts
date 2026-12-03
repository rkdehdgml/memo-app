import { useCallback, useEffect, useRef, useState } from "react";

export type SaveStatus = "saved" | "dirty" | "saving" | "error";
type Json = unknown;

interface Options {
  delayMs?: number;
  save: (doc: Json) => Promise<void>;
}

/**
 * 입력이 멈춘 뒤 delayMs 지나면 마지막 문서만 저장한다. 저장은 한 번에 하나씩만 돈다.
 * 실패하면 status는 error이고 내용은 보관하며, 다음 schedule·flush에서 다시 저장해 본다.
 * 실패했는데 그 사이 더 새 입력이 들어와 있었다면 새 입력을 이어서 저장해 본다.
 * shortcut: 실패 뒤 사용자가 아무것도 하지 않으면 자동 재시도는 없다(상태줄에 오류가 보인다). 필요하면 주기 재시도를 붙인다.
 */
export function useAutosave({ delayMs = 1000, save }: Options) {
  const [status, setStatus] = useState<SaveStatus>("saved");
  const pending = useRef<Json | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const running = useRef<Promise<void> | null>(null);
  const saveRef = useRef(save);
  saveRef.current = save;

  const loop = useCallback(async () => {
    while (pending.current !== null) {
      const doc = pending.current;
      pending.current = null;
      setStatus("saving");
      try {
        await saveRef.current(doc);
      } catch {
        if (pending.current === null) {
          pending.current = doc; // 더 새 입력이 없으면 실패한 내용을 보관하고 멈춘다
          setStatus("error");
          return;
        }
        // 더 새 입력이 있으면 그것을 이어서 저장해 본다(또 실패하면 위에서 멈춘다)
      }
    }
    setStatus("saved");
  }, []);

  const drain = useCallback((): Promise<void> => {
    if (running.current) return running.current;
    if (pending.current === null) return Promise.resolve();
    // running 해제는 반드시 대입 뒤에 일어나야 하므로 .finally로 미룬다(동기로 끝나도 안전).
    const p = loop();
    running.current = p;
    void p.finally(() => {
      if (running.current === p) running.current = null;
    });
    return p;
  }, [loop]);

  const schedule = useCallback(
    (doc: Json) => {
      pending.current = doc;
      setStatus("dirty");
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void drain(), delayMs);
    },
    [delayMs, drain],
  );

  /** 저장할 것을 모두 저장한다. 끝까지 저장됐으면 true, 실패해 초안이 남았으면 false. */
  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    // 진행 중인 저장이 끝난 뒤 남은 입력까지 처리한다.
    for (;;) {
      await drain();
      if (running.current === null) break;
    }
    return pending.current === null;
  }, [drain]);

  /** 아직 저장하지 못한 마지막 문서(없으면 null). */
  const getPending = useCallback(() => pending.current, []);

  useEffect(() => () => clearTimeout(timer.current), []);

  return { schedule, flush, getPending, status };
}
