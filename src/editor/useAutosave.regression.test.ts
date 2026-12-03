import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAutosave } from "./useAutosave";

const doc = (n: number) => ({ type: "doc", n });
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("useAutosave 회귀(검토 3)", () => {
  it("저장할 것이 없을 때 flush를 한 뒤에도 다음 입력이 정상적으로 저장된다", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() => useAutosave({ delayMs: 1000, save }));
    await act(async () => { await result.current.flush(); });
    await act(async () => { await result.current.flush(); });
    act(() => { result.current.schedule(doc(1)); });
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(save).toHaveBeenCalledWith(doc(1));
    act(() => { result.current.schedule(doc(2)); });
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(save).toHaveBeenLastCalledWith(doc(2));
    expect(result.current.status).toBe("saved");
  });

  it("save가 동기적으로 예외를 던져도 다음 저장이 막히지 않는다", async () => {
    const save = vi.fn(() => { throw new Error("동기 오류"); });
    const { result } = renderHook(() => useAutosave({ delayMs: 10, save }));
    act(() => { result.current.schedule(doc(1)); });
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(result.current.status).toBe("error");
    save.mockImplementation(() => undefined as never);
    act(() => { result.current.schedule(doc(2)); });
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(save).toHaveBeenLastCalledWith(doc(2));
    expect(result.current.status).toBe("saved");
  });

  it("저장하는 동안 들어온 새 입력은, 먼저 하던 저장이 실패해도 자동으로 이어서 저장한다", async () => {
    const rejects: Array<(e: unknown) => void> = [];
    const save = vi.fn()
      .mockImplementationOnce(() => new Promise<void>((_, rej) => { rejects.push(rej); }))
      .mockResolvedValue(undefined);
    const { result } = renderHook(() => useAutosave({ delayMs: 100, save }));
    act(() => { result.current.schedule(doc(1)); });
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    act(() => { result.current.schedule(doc(2)); });
    await act(async () => { await vi.advanceTimersByTimeAsync(100); }); // 새 입력의 타이머가 먼저 소진된다
    await act(async () => { rejects[0]("디스크 오류"); await vi.advanceTimersByTimeAsync(0); });
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith(doc(2));
    expect(result.current.status).toBe("saved");
  });

  it("flush는 성공하면 true, 실패하면 false를 돌려주고 실패한 초안을 getPending으로 꺼낼 수 있다", async () => {
    const save = vi.fn().mockRejectedValueOnce("디스크 오류").mockResolvedValue(undefined);
    const { result } = renderHook(() => useAutosave({ delayMs: 1000, save }));
    let ok: boolean | undefined;
    await act(async () => { ok = await result.current.flush(); });
    expect(ok).toBe(true);
    act(() => { result.current.schedule(doc(5)); });
    await act(async () => { ok = await result.current.flush(); });
    expect(ok).toBe(false);
    expect(result.current.getPending()).toEqual(doc(5));
    await act(async () => { ok = await result.current.flush(); });
    expect(ok).toBe(true);
    expect(result.current.getPending()).toBeNull();
  });
});
