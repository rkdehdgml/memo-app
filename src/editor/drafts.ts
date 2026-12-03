/**
 * 탭을 닫을 때 시작한 저장과, 저장에 실패한 초안을 메모 경로별로 기억한다.
 * 같은 메모를 바로 다시 열 때 (1) 저장이 끝나기를 기다린 뒤 읽고 (2) 실패한 초안이 있으면 파일보다 우선해 되살린다.
 */
const inflight = new Map<string, Set<Promise<unknown>>>();
const failed = new Map<string, unknown>();

export function trackSave(path: string, p: Promise<unknown>) {
  const set = inflight.get(path) ?? new Set<Promise<unknown>>();
  set.add(p);
  inflight.set(path, set);
  const done = () => {
    set.delete(p);
    if (set.size === 0 && inflight.get(path) === set) inflight.delete(path);
  };
  void p.then(done, done);
}

/** 그 경로의 진행 중인 저장이 모두 끝날 때까지 기다린다(실패해도 기다림은 끝난다). */
export async function waitForSaves(path: string): Promise<void> {
  for (let set = inflight.get(path); set && set.size > 0; set = inflight.get(path)) {
    await Promise.allSettled([...set]);
  }
}

/** 진행 중인 저장이 모두 끝날 때까지 기다린 뒤, 저장하지 못한 초안이 하나도 없으면 true. */
export async function allSettledClean(): Promise<boolean> {
  while (inflight.size > 0) await Promise.allSettled([...inflight.values()].flatMap((s) => [...s]));
  return failed.size === 0;
}

/** 저장하지 못한 초안이 있는 메모 경로 목록. 사용자가 복구하거나 버릴 때까지 남는다(자동으로 버리지 않는다). */
export const listFailed = (): string[] => [...failed.keys()];
/** 지우지 않고 초안을 본다. */
export const peekFailed = (path: string): { doc: unknown } | undefined => (failed.has(path) ? { doc: failed.get(path) } : undefined);

/** 복구 중인 경로. 창을 닫았다 다시 열어도 같은 초안을 두 번 쓰지 않게 창 밖에서 관리한다. */
export const recovering = new Set<string>();
/** 복구한 그 초안일 때만 지운다. 복구하는 동안 더 최신 초안이 생겼으면 남긴다. */
export const clearFailedIf = (path: string, doc: unknown) => void (failed.get(path) === doc && failed.delete(path));

/** 초안이 바탕으로 한 파일 내용(마지막으로 확인한 디스크 본문). 다시 열 때 파일이 바뀌었는지 본다. */
const bases = new Map<string, string>();
const canon = (v: unknown): string =>
  JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x)) ?? "";
let parked = 0;
/** 목록의 키에서 원래 메모 경로를 꺼낸다(따로 보관한 초안은 키 뒤에 번호가 붙어 있다). */
export const pathOfDraft = (key: string) => key.split("\u0000")[0];

export function rememberFailed(path: string, doc: unknown, base?: unknown) {
  failed.set(path, doc);
  if (base === undefined) bases.delete(path);
  else bases.set(path, canon(base));
}
export const clearFailed = (path: string) => void failed.delete(path);

/**
 * 저장하지 못한 초안을 꺼낸다(꺼내면 지워진다). 없으면 undefined.
 * `disk`(지금 파일 본문)가 초안의 바탕과 다르면 덮어쓰지 않도록 따로 보관하고 `{ parked: true }`를 돌려준다.
 */
export function takeFailed(path: string, disk?: unknown): { doc: unknown; parked?: false } | { parked: true } | undefined {
  if (!failed.has(path)) return undefined;
  const doc = failed.get(path);
  const base = bases.get(path);
  failed.delete(path);
  bases.delete(path);
  if (disk !== undefined && base !== undefined && base !== canon(disk)) {
    failed.set(`${path}\u0000${++parked}`, doc);
    return { parked: true };
  }
  return { doc };
}
