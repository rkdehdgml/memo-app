import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { flushAll } from "./flush";

/**
 * 트레이·창 닫기·종료 절차와의 연결. Rust가 `app:flush`를 보내면 열린 메모를 모두 저장하고 결과를 돌려준다.
 * 저장을 마치지 못해 종료가 막히면(`app:quit-blocked`) 알림 함수를 부른다. 해제 함수를 돌려준다.
 */
export async function connectTray(onQuitBlocked: () => void): Promise<() => void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let focused: HTMLElement | null = null;
  let owner = 0; // 마지막 저장 요청만 잠금을 풀 수 있다
  const lock = () => {
    clearTimeout(timer); // 이전 요청의 해제 예약이 이번 잠금을 풀지 않게 한다
    if (!document.body.inert) focused = document.activeElement as HTMLElement | null;
    document.body.inert = true;
  };
  const unlock = () => {
    clearTimeout(timer);
    if (!document.body.inert) return;
    document.body.inert = false;
    focused?.focus?.();
  };
  const offs = await Promise.all([
    listen<number>("app:flush", async (e) => {
      // 저장한 뒤 종료 승인까지 사이에 들어온 입력은 사라지므로 그동안 입력을 막는다.
      lock();
      const mine = ++owner;
      let ok = false;
      try {
        ok = await flushAll();
      } finally {
        // 저장 중 예외가 나도 응답은 반드시 보낸다(안 보내면 Rust가 3초를 기다린다).
        await invoke("flush_done", { id: e.payload, ok }).catch(() => {});
        // 성공이면 앱이 곧 꺼지거나 숨는다. 숨김이었다면 잠시 뒤 다시 입력할 수 있게 한다.
        if (mine === owner) {
          if (ok) timer = setTimeout(unlock, 1000);
          else unlock();
        }
      }
    }),
    // 시간 초과로 종료가 취소되면 저장 응답이 없어도 화면을 다시 쓸 수 있어야 한다.
    listen("app:quit-blocked", () => {
      unlock();
      onQuitBlocked();
    }),
  ]);
  return () => offs.forEach((off) => off());
}
