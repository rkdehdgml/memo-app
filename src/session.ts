import type { Settings, TreeNode } from "./api";
import type { TabsState } from "./tabs";

function notePaths(nodes: TreeNode[], out = new Set<string>()): Set<string> {
  for (const n of nodes) {
    if (n.kind === "note") out.add(n.path);
    else notePaths(n.children, out);
  }
  return out;
}

/** 저장된 탭 중 지금도 있는 메모만 복원한다. 활성이 사라졌으면 마지막 탭이 활성이다. */
export function loadSession(settings: Settings, tree: TreeNode[]): TabsState {
  const exists = notePaths(tree);
  const open = [...new Set(settings.session.open)].filter((p) => exists.has(p));
  const saved = settings.session.active;
  return { open, active: saved !== null && open.includes(saved) ? saved : (open[open.length - 1] ?? null) };
}

/** 탭 상태를 500ms 동안 입력이 멈추면 저장한다. 저장 실패는 던지지 않고 onError로 알린다. */
export function createSessionSaver(save: (s: TabsState) => Promise<void>, delayMs = 500, onError?: (e: unknown) => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: TabsState | null = null;
  // 저장을 차례로 이어 붙인다. flush는 이미 시작된 저장이 끝나기도 기다려, 종료가 쓰기 도중에 끊기지 않게 한다.
  let chain: Promise<void> = Promise.resolve();

  const run = async () => {
    clearTimeout(timer);
    const s = pending;
    pending = null;
    if (s !== null) {
      chain = chain.then(async () => {
        try {
          await save(s);
        } catch (e) {
          onError?.(e);
        }
      });
    }
    await chain;
  };
  return {
    save(s: TabsState) {
      pending = s;
      clearTimeout(timer);
      timer = setTimeout(() => void run(), delayMs);
    },
    flush: run,
  };
}
