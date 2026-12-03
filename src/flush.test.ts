import { beforeEach, describe, expect, it } from "vitest";
import { clearFailed, rememberFailed, trackSave } from "./editor/drafts";
import { flushAll } from "./flush";

beforeEach(() => clearFailed("a.note.json"));

describe("flushAll — 닫힌 탭의 저장 상태까지 본다", () => {
  it("편집기가 없어도 저장하지 못한 초안이 남아 있으면 false", async () => {
    rememberFailed("a.note.json", { type: "doc" });
    expect(await flushAll()).toBe(false);
    clearFailed("a.note.json");
    expect(await flushAll()).toBe(true);
  });

  it("탭을 닫을 때 시작한 저장이 아직 진행 중이면 끝나기를 기다린다", async () => {
    let settled = false;
    let finish!: () => void;
    trackSave("a.note.json", new Promise<void>((r) => { finish = r; }));
    const p = flushAll().then((ok) => { settled = true; return ok; });
    await new Promise((r) => setTimeout(r, 20));
    expect(settled).toBe(false);
    finish();
    expect(await p).toBe(true);
  });

  it("진행 중이던 저장이 실패해 초안이 남으면 false", async () => {
    let fail!: () => void;
    trackSave("a.note.json", new Promise<void>((_, rej) => { fail = () => { rememberFailed("a.note.json", {}); rej(new Error("x")); }; }));
    const p = flushAll();
    fail();
    expect(await p).toBe(false);
  });
});
