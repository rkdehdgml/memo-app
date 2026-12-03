import { allSettledClean } from "./editor/drafts";
/**
 * 저장 안 된 입력을 모두 저장하고 끝날 때까지 기다린다.
 * 창을 숨기거나 앱을 끝내기 전에 호출한다(Task 9). 열려 있는 편집기가 `note:flush`를 듣고 자기 저장을 등록한다.
 * 모두 저장됐으면 true, 저장하지 못한 입력이 남았으면 false(호출하는 쪽이 계속할지 정한다).
 */
export const FLUSH_EVENT = "note:flush";

export interface FlushDetail { waits: Promise<unknown>[] }

export async function flushAll(): Promise<boolean> {
  const detail: FlushDetail = { waits: [] };
  window.dispatchEvent(new CustomEvent<FlushDetail>(FLUSH_EVENT, { detail }));
  const results = await Promise.all(detail.waits);
  const editorsOk = results.every((r) => r !== false);
  // 이미 닫은 탭의 저장(진행 중·실패)도 본다. 실패한 초안은 그 메모를 다시 열어야 되살아나므로 그동안은 false.
  return (await allSettledClean()) && editorsOk;
}
