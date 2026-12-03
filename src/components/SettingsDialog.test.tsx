import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Settings } from "../api";

const api = vi.hoisted(() => ({ listBackups: vi.fn(), openNotesDir: vi.fn() }));
vi.mock("../api", async (orig) => ({ ...(await orig<typeof import("../api")>()), api }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: vi.fn().mockResolvedValue("0.1.0") }));

import { SettingsDialog } from "./SettingsDialog";

const base: Settings = { notesDir: "C:\\notes", theme: "paper", mode: "light", fontSize: 17, closeToTray: true, autostart: false, session: { open: [], active: null } };

function setup(over: Partial<React.ComponentProps<typeof SettingsDialog>> = {}, s: Partial<Settings> = {}) {
  const p = {
    settings: { ...base, ...s },
    onPatch: vi.fn(),
    onChangeDir: vi.fn().mockResolvedValue(undefined),
    onAutostart: vi.fn().mockResolvedValue(undefined),
    onRestore: vi.fn().mockResolvedValue(undefined),
    onClose: vi.fn(),
    pickDir: vi.fn().mockResolvedValue("D:\\새 위치"),
    ...over,
  };
  render(<SettingsDialog {...p} />);
  return p;
}
const tab = (name: string) => fireEvent.click(screen.getByRole("tab", { name }));

beforeEach(() => {
  api.listBackups.mockReset().mockResolvedValue([{ id: "2026-12-03", date: "2026-12-03" }, { id: "2026-12-02", date: "2026-12-02" }]);
  api.openNotesDir.mockReset().mockResolvedValue(undefined);
});

describe("SettingsDialog", () => {
  it("6개 탭이 있고 처음엔 저장 위치를 보인다", () => {
    setup();
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["저장 위치", "화면", "백업", "시작과 트레이", "단축키", "정보"]);
    expect(screen.getByText("C:\\notes")).toBeInTheDocument();
  });

  it("열면 포커스가 창 안에 있어 Esc가 바로 먹는다", () => {
    setup();
    expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true);
  });

  it("마지막 요소에서 Tab을 누르면 창 안 처음으로 돌아온다", () => {
    setup();
    const dialog = screen.getByRole("dialog");
    const items = [...dialog.querySelectorAll<HTMLElement>('button:not([disabled]):not([tabindex="-1"]), input:not([disabled])')];
    items[items.length - 1].focus();
    fireEvent.keyDown(items[items.length - 1], { key: "Tab" });
    expect(document.activeElement).toBe(items[0]);
  });

  it("화면: 글꼴 목록은 테마 기본·시스템·20개이고, 고르면 onPatch({fontFamily})", () => {
    const p = setup();
    tab("화면");
    const select = screen.getByRole("combobox", { name: "글꼴" }) as HTMLSelectElement;
    expect(select.options).toHaveLength(22);
    expect(select.value).toBe("");
    fireEvent.change(select, { target: { value: "jua" } });
    expect(p.onPatch).toHaveBeenCalledWith({ fontFamily: "jua" });
    fireEvent.change(select, { target: { value: "" } });
    expect(p.onPatch).toHaveBeenLastCalledWith({ fontFamily: "" });
  });

  it("화면: 저장된 글꼴이 목록에 없으면 테마 기본으로 보인다", () => {
    setup({}, { fontFamily: "없는-글꼴" });
    tab("화면");
    expect((screen.getByRole("combobox", { name: "글꼴" }) as HTMLSelectElement).value).toBe("");
  });

  it("화면: 테마 카드 3개·모드 3개, 모드를 다크로 바꾸면 onPatch({mode:'dark'})", () => {
    const p = setup();
    tab("화면");
    expect(screen.getAllByRole("radio", { name: /크림 종이|줄노트|모눈 방안지/ })).toHaveLength(3);
    expect(screen.getAllByRole("radio", { name: /라이트|다크|시스템/ })).toHaveLength(3);
    fireEvent.click(screen.getByRole("radio", { name: "다크" }));
    expect(p.onPatch).toHaveBeenCalledWith({ mode: "dark" });
    fireEvent.click(screen.getByRole("radio", { name: /줄노트/ }));
    expect(p.onPatch).toHaveBeenCalledWith({ theme: "ruled" });
    expect(screen.getByRole("radio", { name: /크림 종이/ })).toHaveAttribute("aria-checked", "true");
  });

  it("글자 크기 슬라이더는 10~40 범위이고 값을 넘긴다", () => {
    const p = setup();
    tab("화면");
    const r = screen.getByRole("slider", { name: "글자 크기" });
    expect(r).toHaveAttribute("min", "10");
    expect(r).toHaveAttribute("max", "40");
    fireEvent.change(r, { target: { value: "20" } });
    expect(p.onPatch).toHaveBeenCalledWith({ fontSize: 20 });
  });

  it("저장 위치 변경: 고른 폴더로 onChangeDir, 취소하면 아무것도 안 한다", async () => {
    const p = setup();
    fireEvent.click(screen.getByRole("button", { name: "변경…" }));
    await waitFor(() => expect(p.onChangeDir).toHaveBeenCalledWith("D:\\새 위치"));
    vi.mocked(p.onChangeDir).mockClear();
    vi.mocked(p.pickDir).mockResolvedValue(null);
    fireEvent.click(screen.getByRole("button", { name: "변경…" }));
    await waitFor(() => expect(p.pickDir).toHaveBeenCalledTimes(2));
    expect(p.onChangeDir).not.toHaveBeenCalled();
  });

  it("저장 위치 변경이 거절되면 오류 메시지를 보이고 다시 시도할 수 있다", async () => {
    const p = setup({ onChangeDir: vi.fn().mockRejectedValue("경로를 쓸 수 없습니다: 비어 있지 않은 폴더") });
    fireEvent.click(screen.getByRole("button", { name: "변경…" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("비어 있지 않은 폴더");
    expect(screen.getByRole("button", { name: "변경…" })).toBeEnabled();
    expect(p.onChangeDir).toHaveBeenCalledTimes(1);
  });

  it("폴더 열기", async () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "폴더 열기" }));
    await waitFor(() => expect(api.openNotesDir).toHaveBeenCalled());
  });

  it("백업: 마지막 백업 날짜를 보이고, 복원은 확인을 거쳐야 실행된다", async () => {
    const p = setup();
    tab("백업");
    expect(await screen.findByText("마지막 백업: 2026-12-03")).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "복원…" })[1]);
    expect(p.onRestore).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "복원 확인" }));
    await waitFor(() => expect(p.onRestore).toHaveBeenCalledWith("2026-12-02"));
  });

  it("백업이 없으면 안내한다", async () => {
    api.listBackups.mockResolvedValue([]);
    setup();
    tab("백업");
    expect(await screen.findByText("아직 백업이 없습니다.")).toBeInTheDocument();
  });

  it("복원이 실패하면 오류를 보인다", async () => {
    setup({ onRestore: vi.fn().mockRejectedValue("백업을 찾을 수 없습니다") });
    tab("백업");
    fireEvent.click((await screen.findAllByRole("button", { name: "복원…" }))[0]);
    fireEvent.click(screen.getByRole("button", { name: "복원 확인" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("백업을 찾을 수 없습니다");
  });

  it("시작과 트레이: 트레이 숨기기는 바로 저장, 자동 시작은 onAutostart를 거치며 실패하면 오류를 보인다", async () => {
    const p = setup({ onAutostart: vi.fn().mockRejectedValue("자동 시작 설정을 바꾸지 못했습니다") });
    tab("시작과 트레이");
    fireEvent.click(screen.getByRole("checkbox", { name: /트레이로 숨기기/ }));
    expect(p.onPatch).toHaveBeenCalledWith({ closeToTray: false });
    expect(screen.getByRole("checkbox", { name: /자동으로 실행/ })).not.toBeChecked(); // 기본은 꺼짐
    fireEvent.click(screen.getByRole("checkbox", { name: /자동으로 실행/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("바꾸지 못했습니다");
    expect(p.onAutostart).toHaveBeenCalledWith(true);
  });

  it("단축키 표는 메뉴의 단축키를 보이고, 정보 탭에는 로컬 저장 안내가 있다", async () => {
    setup();
    tab("단축키");
    expect(screen.getByText("Ctrl+Shift+F")).toBeInTheDocument();
    tab("정보");
    expect(screen.getByText(/네트워크로 전송하지 않습니다/)).toBeInTheDocument();
    expect(await screen.findByText(/v0\.1\.0/)).toBeInTheDocument();
  });

  it("↓ ↑ 로 탭을 옮기고 Esc로 닫는다(복원 확인 중이면 확인만 닫는다)", async () => {
    const p = setup();
    const first = screen.getByRole("tab", { name: "저장 위치" });
    first.focus();
    fireEvent.keyDown(first, { key: "ArrowDown" });
    expect(screen.getByRole("tab", { name: "화면" })).toHaveAttribute("aria-selected", "true");
    tab("백업");
    fireEvent.click((await screen.findAllByRole("button", { name: "복원…" }))[0]);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(p.onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(p.onClose).toHaveBeenCalled();
  });
});
