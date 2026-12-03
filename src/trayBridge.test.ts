import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  handlers: {} as Record<string, (e: { payload: unknown }) => unknown>,
  invoke: vi.fn(),
  flushAll: vi.fn(),
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async (name: string, fn: (e: { payload: unknown }) => unknown) => {
    h.handlers[name] = fn;
    return () => delete h.handlers[name];
  }),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: h.invoke }));
vi.mock("./flush", () => ({ flushAll: h.flushAll }));

import { connectTray } from "./trayBridge";

beforeEach(() => {
  h.invoke.mockReset().mockResolvedValue(undefined);
  h.flushAll.mockReset();
});

describe("connectTray", () => {
  it("저장 요청을 받으면 저장하고 결과(성공·실패)를 요청 번호와 함께 돌려준다", async () => {
    await connectTray(() => {});
    h.flushAll.mockResolvedValueOnce(true);
    await h.handlers["app:flush"]({ payload: 7 });
    expect(h.invoke).toHaveBeenLastCalledWith("flush_done", { id: 7, ok: true });
    h.flushAll.mockResolvedValueOnce(false);
    await h.handlers["app:flush"]({ payload: 8 });
    expect(h.invoke).toHaveBeenLastCalledWith("flush_done", { id: 8, ok: false });
  });

  it("저장하고 응답할 때까지 입력을 막고, 실패하면 바로·성공하면 잠시 뒤 다시 연다", async () => {
    await connectTray(() => {});
    let during: boolean | undefined;
    h.flushAll.mockImplementationOnce(async () => { during = document.body.inert; return false; });
    await h.handlers["app:flush"]({ payload: 1 });
    expect(during).toBe(true);
    expect(document.body.inert).toBe(false);
    vi.useFakeTimers();
    h.flushAll.mockResolvedValueOnce(true);
    await h.handlers["app:flush"]({ payload: 2 });
    expect(document.body.inert).toBe(true); // 종료라면 이 사이에 앱이 꺼진다
    vi.advanceTimersByTime(1000);
    expect(document.body.inert).toBe(false);
    vi.useRealTimers();
  });

  it("이전 요청의 해제 타이머는 다음 요청의 잠금을 풀지 않고, 종료가 막히면 바로 푼다", async () => {
    vi.useFakeTimers();
    await connectTray(() => {});
    h.flushAll.mockResolvedValueOnce(true);
    await h.handlers["app:flush"]({ payload: 1 });
    h.flushAll.mockReturnValueOnce(new Promise(() => {})); // 응답이 오지 않는 저장
    void h.handlers["app:flush"]({ payload: 2 });
    vi.advanceTimersByTime(1000);
    expect(document.body.inert).toBe(true);
    await h.handlers["app:quit-blocked"]({ payload: null });
    expect(document.body.inert).toBe(false);
    vi.useRealTimers();
  });

  it("늦게 끝난 이전 요청(실패·성공)은 새 요청의 잠금을 풀지 않는다", async () => {
    for (const late of [false, true]) {
      document.body.inert = false;
      vi.useFakeTimers();
      await connectTray(() => {});
      let finish!: (ok: boolean) => void;
      h.flushAll.mockReturnValueOnce(new Promise<boolean>((r) => { finish = r; }));
      const first = h.handlers["app:flush"]({ payload: 1 }) as Promise<void>;
      h.flushAll.mockReturnValueOnce(new Promise(() => {}));
      void h.handlers["app:flush"]({ payload: 2 });
      finish(late);
      await first;
      vi.advanceTimersByTime(1000);
      expect(document.body.inert).toBe(true);
      vi.useRealTimers();
    }
  });

  it("저장 중 예외가 나도 실패로 응답한다", async () => {
    await connectTray(() => {});
    h.flushAll.mockRejectedValueOnce(new Error("x"));
    await expect(h.handlers["app:flush"]({ payload: 9 })).rejects.toThrow();
    expect(h.invoke).toHaveBeenLastCalledWith("flush_done", { id: 9, ok: false });
  });

  it("종료가 막히면 알리고, 해제하면 더 듣지 않는다", async () => {
    const blocked = vi.fn();
    const off = await connectTray(blocked);
    h.handlers["app:quit-blocked"]({ payload: null });
    expect(blocked).toHaveBeenCalledTimes(1);
    off();
    expect(h.handlers["app:flush"]).toBeUndefined();
  });
});
