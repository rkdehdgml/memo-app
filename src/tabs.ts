export interface TabsState { open: string[]; active: string | null }

export type TabsAction =
  | { type: "open"; path: string }
  | { type: "close"; path: string }
  | { type: "rename"; from: string; to: string }
  | { type: "remove"; path: string }
  | { type: "restore"; state: TabsState }
  /** 시작 때 저장된 탭을 복원한다. 복원이 끝나기 전에 사용자가 연 탭은 지우지 않고 그 탭을 활성으로 둔다. */
  | { type: "restoreInitial"; state: TabsState };

const within = (p: string, base: string) => p === base || p.startsWith(`${base}/`);

/** pred에 걸린 탭을 닫는다. 활성이 닫히면 원래 자리의 오른쪽 이웃, 없으면 왼쪽, 없으면 null. */
function drop(s: TabsState, pred: (p: string) => boolean): TabsState {
  const open = s.open.filter((p) => !pred(p));
  if (open.length === s.open.length) return s;
  if (s.active === null || !pred(s.active)) return { open, active: s.active };
  const at = s.open.indexOf(s.active);
  const right = s.open.slice(at + 1).find((p) => !pred(p));
  const left = s.open.slice(0, at).reverse().find((p) => !pred(p));
  return { open, active: right ?? left ?? null };
}

export function tabsReducer(s: TabsState, a: TabsAction): TabsState {
  switch (a.type) {
    case "open":
      return { open: s.open.includes(a.path) ? s.open : [...s.open, a.path], active: a.path };
    case "close":
      return drop(s, (p) => p === a.path);
    case "remove":
      return drop(s, (p) => within(p, a.path));
    case "rename": {
      const swap = (p: string) => (within(p, a.from) ? a.to + p.slice(a.from.length) : p);
      return { open: s.open.map(swap), active: s.active === null ? null : swap(s.active) };
    }
    case "restoreInitial": {
      const open = [...new Set([...a.state.open, ...s.open])];
      const active = s.active ?? (a.state.active !== null && open.includes(a.state.active) ? a.state.active : (open[0] ?? null));
      return { open, active };
    }
    case "restore": {
      const open = [...new Set(a.state.open)];
      const active = a.state.active !== null && open.includes(a.state.active) ? a.state.active : (open[0] ?? null);
      return { open, active };
    }
  }
}
