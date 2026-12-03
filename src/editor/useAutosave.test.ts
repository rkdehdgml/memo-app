import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAutosave } from "./useAutosave";

const doc = (n: number) => ({ type: "doc", n });

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("useAutosave", () => {
  it("입력 3번 뒤 1000ms가 지나면 마지막 문서로 한 번만 저장한다", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() => useAutosave({ delayMs: 1000, save }));
    act(() => { result.current.schedule(doc(1)); });
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    act(() => { result.current.schedule(doc(2)); });
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    act(() => { result.current.schedule(doc(3)); });
    expect(result.current.status).toBe("dirty");
    await act(async () => { await vi.advanceTimersByTimeAsync(999); });
    expect(save).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith(doc(3));
    expect(result.current.status).toBe("saved");
  });

  it("flush는 대기 중인 저장을 기다리지 않고 바로 실행한다", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() => useAutosave({ delayMs: 1000, save }));
    act(() => { result.current.schedule(doc(7)); });
    await act(async () => { await result.current.flush(); });
    expect(save).toHaveBeenCalledWith(doc(7));
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("저장할 것이 없으면 flush는 아무것도 저장하지 않는다", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() => useAutosave({ delayMs: 1000, save }));
    await act(async () => { await result.current.flush(); });
    expect(save).not.toHaveBeenCalled();
    expect(result.current.status).toBe("saved");
  });

  it("저장이 실패하면 error이고, 다음 입력에서 다시 저장한다", async () => {
    const save = vi.fn().mockRejectedValueOnce("디스크 오류").mockResolvedValue(undefined);
    const { result } = renderHook(() => useAutosave({ delayMs: 1000, save }));
    act(() => { result.current.schedule(doc(1)); });
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(result.current.status).toBe("error");
    act(() => { result.current.schedule(doc(2)); });
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(save).toHaveBeenLastCalledWith(doc(2));
    expect(result.current.status).toBe("saved");
  });

  it("실패한 뒤 flush를 부르면 마지막 내용을 다시 저장해 본다", async () => {
    const save = vi.fn().mockRejectedValueOnce("디스크 오류").mockResolvedValue(undefined);
    const { result } = renderHook(() => useAutosave({ delayMs: 1000, save }));
    act(() => { result.current.schedule(doc(1)); });
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    await act(async () => { await result.current.flush(); });
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith(doc(1));
    expect(result.current.status).toBe("saved");
  });

  it("저장하는 도중 새 입력이 오면 겹쳐 저장하지 않고 끝난 뒤 새 내용을 저장한다", async () => {
    let inFlight = 0, maxInFlight = 0;
    const done: Array<() => void> = [];
    const save = vi.fn(() => new Promise<void>((res) => {
      inFlight++; maxInFlight = Math.max(maxInFlight, inFlight);
      done.push(() => { inFlight--; res(); });
    }));
    const { result } = renderHook(() => useAutosave({ delayMs: 1000, save }));
    act(() => { result.current.schedule(doc(1)); });
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(result.current.status).toBe("saving");
    act(() => { result.current.schedule(doc(2)); });
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(save).toHaveBeenCalledTimes(1);
    await act(async () => { done[0](); await vi.advanceTimersByTimeAsync(0); });
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith(doc(2));
    await act(async () => { done[1](); await vi.advanceTimersByTimeAsync(0); });
    expect(maxInFlight).toBe(1);
    expect(result.current.status).toBe("saved");
  });
});
