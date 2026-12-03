import type { Settings } from "./api";

/**
 * 설정 쓰기를 한 줄로 세운다. 테마 변경과 세션 저장이 동시에 와도 하나씩 처리하고,
 * 뒤 요청은 앞 요청이 저장한 값 위에서 고치므로 오래된 값이 디스크에 남지 않는다.
 */
export function createSettingsWriter(initial: Settings, write: (s: Settings) => Promise<Settings>) {
  let current = initial;
  let chain: Promise<unknown> = Promise.resolve();
  return {
    get current() {
      return current;
    },
    /** 다른 명령이 이미 디스크에 저장한 값을 대기열에 반영한다(쓰지 않는다). */
    adopt(saved: Partial<Settings>): Promise<Settings> {
      const run = chain.then(() => (current = { ...current, ...saved }));
      chain = run;
      return run;
    },
    update(mutate: (s: Settings) => Settings): Promise<Settings> {
      const run = chain.then(async () => {
        const saved = await write(mutate(current));
        current = saved;
        return saved;
      });
      chain = run.catch(() => undefined); // 실패해도 다음 요청은 계속 처리한다
      return run;
    },
  };
}
