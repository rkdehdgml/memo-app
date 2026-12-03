import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Settings, TreeNode } from "./api";
import { createSessionSaver, loadSession } from "./session";
import { createSettingsWriter } from "./settingsQueue";

const note = (path: string): TreeNode => ({ name: path, path, kind: "note", children: [] });
const TREE: TreeNode[] = [
  { name: "개인", path: "개인", kind: "folder", children: [note("개인/a.note.json"), note("개인/b.note.json")] },
  note("c.note.json"),
];
const settings = (open: string[], active: string | null): Settings => ({
  notesDir: "x", theme: "paper", mode: "system", fontSize: 17, closeToTray: true, autostart: false, session: { open, active },
});

describe("loadSession", () => {
  it("저장된 탭을 순서대로 복원한다", () => {
    expect(loadSession(settings(["c.note.json", "개인/a.note.json"], "개인/a.note.json"), TREE)).toEqual({
      open: ["c.note.json", "개인/a.note.json"], active: "개인/a.note.json",
    });
  });

  it("삭제된 파일 경로는 걸러내고, 활성이 걸러지면 마지막 탭이 활성이 된다", () => {
    expect(loadSession(settings(["개인/a.note.json", "없음.note.json", "개인/b.note.json"], "없음.note.json"), TREE)).toEqual({
      open: ["개인/a.note.json", "개인/b.note.json"], active: "개인/b.note.json",
    });
  });

  it("폴더 경로나 중복은 탭이 되지 못한다", () => {
    expect(loadSession(settings(["개인", "c.note.json", "c.note.json"], "개인"), TREE)).toEqual({ open: ["c.note.json"], active: "c.note.json" });
  });

  it("남은 탭이 없으면 빈 상태", () => {
    expect(loadSession(settings(["없음.note.json"], "없음.note.json"), TREE)).toEqual({ open: [], active: null });
  });

  it("active가 null이어도 탭이 있으면 마지막 탭을 활성으로 둔다", () => {
    expect(loadSession(settings(["c.note.json"], null), TREE).active).toBe("c.note.json");
  });
});

describe("createSessionSaver", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("빠른 연속 호출은 마지막 값만 500ms 뒤에 저장한다", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const s = createSessionSaver(save, 500);
    s.save({ open: ["a"], active: "a" });
    await vi.advanceTimersByTimeAsync(200);
    s.save({ open: ["a", "b"], active: "b" });
    await vi.advanceTimersByTimeAsync(499);
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith({ open: ["a", "b"], active: "b" });
  });

  it("flush는 기다리지 않고 바로 저장하고, 저장할 것이 없으면 아무것도 하지 않는다", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const s = createSessionSaver(save, 500);
    await s.flush();
    expect(save).not.toHaveBeenCalled();
    s.save({ open: ["a"], active: "a" });
    await s.flush();
    expect(save).toHaveBeenCalledWith({ open: ["a"], active: "a" });
    await vi.advanceTimersByTimeAsync(1000);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("저장이 실패해도 예외를 밖으로 던지지 않고 onError로 알린다", async () => {
    const onError = vi.fn();
    const s = createSessionSaver(vi.fn().mockRejectedValue("디스크 오류"), 10, onError);
    s.save({ open: [], active: null });
    await vi.advanceTimersByTimeAsync(10);
    expect(onError).toHaveBeenCalledWith("디스크 오류");
  });
});

describe("createSettingsWriter", () => {
  it("동시에 요청해도 하나씩 차례로 쓰고, 뒤 요청은 앞 결과 위에서 고친다", async () => {
    const order: string[] = [];
    let inFlight = 0, max = 0;
    const write = vi.fn(async (s: Settings) => {
      inFlight++; max = Math.max(max, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      order.push(`${s.theme}/${s.session.open.join(",")}`);
      inFlight--;
      return s;
    });
    const w = createSettingsWriter(settings([], null), write);
    await Promise.all([
      w.update((s) => ({ ...s, theme: "grid" })),
      w.update((s) => ({ ...s, session: { open: ["a"], active: "a" } })),
    ]);
    expect(max).toBe(1);
    expect(order).toEqual(["grid/", "grid/a"]);
    expect(w.current.theme).toBe("grid");
  });

  it("쓰기가 실패하면 현재 값은 그대로이고 다음 요청은 정상 처리된다", async () => {
    const write = vi.fn().mockRejectedValueOnce("실패").mockImplementation(async (s: Settings) => s);
    const w = createSettingsWriter(settings([], null), write);
    await expect(w.update((s) => ({ ...s, theme: "grid" }))).rejects.toBe("실패");
    expect(w.current.theme).toBe("paper");
    await w.update((s) => ({ ...s, mode: "dark" }));
    expect(w.current).toMatchObject({ theme: "paper", mode: "dark" });
  });
});

describe("createSessionSaver — 종료 때의 flush", () => {
  it("이미 시작된 저장이 끝나기를 기다린다(종료가 쓰기 도중에 끊기지 않게)", async () => {
    vi.useRealTimers();
    let finish!: () => void;
    const save = vi.fn(() => new Promise<void>((r) => { finish = r; }));
    const s = createSessionSaver(save, 5);
    s.save({ open: [], active: null });
    await new Promise((r) => setTimeout(r, 30)); // 타이머가 돌아 쓰기가 시작됨
    expect(save).toHaveBeenCalledTimes(1);
    let done = false;
    const p = s.flush().then(() => { done = true; });
    await new Promise((r) => setTimeout(r, 20));
    expect(done).toBe(false);
    finish();
    await p;
    expect(done).toBe(true);
  });
});
