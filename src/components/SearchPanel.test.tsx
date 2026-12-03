import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SearchHit, TrashItem } from "../api";
const hitButtons = () => screen.getAllByRole("button").filter((b) => b.classList.contains("search-hit"));

const api = vi.hoisted(() => ({ listTrash: vi.fn(), restoreTrash: vi.fn(), purgeTrash: vi.fn(), searchNotes: vi.fn() }));
vi.mock("../api", async (orig) => ({ ...(await orig<typeof import("../api")>()), api }));

import { SearchPanel } from "./SearchPanel";
import { TrashDialog } from "./TrashDialog";

const hit = (path: string, title: string, snippet = ""): SearchHit => ({ path, title, snippet });
const type = (value: string) => fireEvent.change(screen.getByRole("textbox", { name: "검색어" }), { target: { value } });

describe("SearchPanel", () => {
  it("입력이 멈춘 뒤 한 번만 검색하고, 결과를 누르면 그 경로로 연다", async () => {
    const search = vi.fn().mockResolvedValue([hit("개인/a.note.json", "a", "…예산 검토…")]);
    const onOpen = vi.fn();
    render(<SearchPanel onOpen={onOpen} onClose={() => {}} search={search} delayMs={20} />);
    type("예");
    type("예산");
    await screen.findByText("…예산 검토…");
    expect(search).toHaveBeenCalledTimes(1);
    expect(search).toHaveBeenCalledWith("예산");
    fireEvent.click(screen.getByRole("button", { name: /예산 검토/ }));
    expect(onOpen).toHaveBeenCalledWith("개인/a.note.json");
  });

  it("기본 검색을 쓸 때도 결과가 도착한 뒤 같은 검색을 다시 부르지 않는다", async () => {
    api.searchNotes.mockReset().mockImplementation(async () => [hit("a.note.json", "a", "…본문…")]);
    render(<SearchPanel onOpen={() => {}} onClose={() => {}} delayMs={20} />);
    type("본문");
    await screen.findByText("…본문…");
    await new Promise((r) => setTimeout(r, 150));
    expect(api.searchNotes).toHaveBeenCalledTimes(1);
  });

  it("결과가 없으면 안내하고, 빈 입력이면 검색하지 않는다", async () => {
    const search = vi.fn().mockResolvedValue([]);
    render(<SearchPanel onOpen={() => {}} onClose={() => {}} search={search} delayMs={10} />);
    type("   ");
    await act(async () => { await new Promise((r) => setTimeout(r, 40)); });
    expect(search).not.toHaveBeenCalled();
    type("없는말");
    expect(await screen.findByText("일치하는 메모가 없습니다.")).toBeInTheDocument();
  });

  it("검색이 실패하면 오류를 보인다", async () => {
    render(<SearchPanel onOpen={() => {}} onClose={() => {}} search={() => Promise.reject("검색에 실패했습니다")} delayMs={10} />);
    type("가");
    expect(await screen.findByRole("alert")).toHaveTextContent("검색에 실패했습니다");
  });

  it("늦게 도착한 이전 검색 결과가 새 결과를 덮어쓰지 않는다", async () => {
    let finishOld!: (h: SearchHit[]) => void;
    const search = vi.fn((q: string) => (q === "옛" ? new Promise<SearchHit[]>((r) => { finishOld = r; }) : Promise.resolve([hit("n.note.json", "새 결과")])));
    render(<SearchPanel onOpen={() => {}} onClose={() => {}} search={search} delayMs={10} />);
    type("옛");
    await waitFor(() => expect(search).toHaveBeenCalledWith("옛"));
    type("새");
    await screen.findByText("새 결과");
    await act(async () => { finishOld([hit("옛.note.json", "옛 결과")]); });
    expect(screen.queryByText("옛 결과")).toBeNull();
    expect(screen.getByText("새 결과")).toBeInTheDocument();
  });

  it("Enter는 첫 결과를 열고, Esc는 닫으며, ↓로 결과 사이를 옮긴다", async () => {
    const search = vi.fn().mockResolvedValue([hit("a.note.json", "에이"), hit("b.note.json", "비")]);
    const onOpen = vi.fn();
    const onClose = vi.fn();
    render(<SearchPanel onOpen={onOpen} onClose={onClose} search={search} delayMs={10} />);
    type("x");
    await screen.findByText("에이");
    const input = screen.getByRole("textbox", { name: "검색어" });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(hitButtons()[0]).toHaveFocus();
    fireEvent.keyDown(hitButtons()[0], { key: "ArrowDown" });
    expect(hitButtons()[1]).toHaveFocus();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onOpen).toHaveBeenCalledWith("a.note.json");
    fireEvent.keyDown(input, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });
});

const item = (id: string, name: string): TrashItem => ({ id, name, original: `개인/${name}`, deletedAt: "2026-12-03T01:00:00Z" });

describe("TrashDialog", () => {
  it("열면 포커스가 창 안에 있어 Esc가 바로 먹는다", async () => {
    api.listTrash.mockResolvedValue([]);
    render(<TrashDialog onClose={() => {}} onRestored={() => {}} />);
    expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true);
  });

  beforeEach(() => {
    api.listTrash.mockReset().mockResolvedValue([item("1-1", "회의.note.json"), item("2-1", "폴더")]);
    api.restoreTrash.mockReset().mockResolvedValue("개인/회의.note.json");
    api.purgeTrash.mockReset().mockResolvedValue(undefined);
  });

  it("목록을 보이고 복원하면 알리고 목록을 다시 읽는다", async () => {
    const onRestored = vi.fn();
    render(<TrashDialog onClose={() => {}} onRestored={onRestored} />);
    expect(await screen.findByText("회의")).toBeInTheDocument();
    api.listTrash.mockResolvedValue([item("2-1", "폴더")]);
    fireEvent.click(screen.getAllByRole("button", { name: "복원" })[0]);
    await waitFor(() => expect(api.restoreTrash).toHaveBeenCalledWith("1-1"));
    expect(onRestored).toHaveBeenCalledWith("개인/회의.note.json");
    await waitFor(() => expect(screen.queryByText("회의")).toBeNull());
  });

  it("영구 삭제는 확인을 거친 뒤에만 실행하고, 취소하면 아무것도 지우지 않는다", async () => {
    render(<TrashDialog onClose={() => {}} onRestored={() => {}} />);
    await screen.findByText("회의");
    fireEvent.click(screen.getAllByRole("button", { name: "영구 삭제" })[0]);
    expect(api.purgeTrash).not.toHaveBeenCalled();
    expect(screen.getByText(/되돌릴 수 없습니다/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(api.purgeTrash).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole("button", { name: "영구 삭제" })[0]);
    fireEvent.click(screen.getByRole("button", { name: "영구 삭제 확인" }));
    await waitFor(() => expect(api.purgeTrash).toHaveBeenCalledTimes(1));
    expect(api.purgeTrash).toHaveBeenCalledWith("1-1");
  });

  it("비어 있으면 안내하고, 불러오기·복원이 실패하면 오류를 보인다", async () => {
    api.listTrash.mockResolvedValue([]);
    const { unmount } = render(<TrashDialog onClose={() => {}} onRestored={() => {}} />);
    expect(await screen.findByText("휴지통이 비어 있습니다.")).toBeInTheDocument();
    unmount();
    api.listTrash.mockResolvedValue([item("1-1", "회의.note.json")]);
    api.restoreTrash.mockRejectedValue("복원하지 못했습니다");
    render(<TrashDialog onClose={() => {}} onRestored={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "복원" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("복원하지 못했습니다");
  });

  it("Esc는 확인 중이면 확인만 닫고, 아니면 창을 닫는다", async () => {
    const onClose = vi.fn();
    render(<TrashDialog onClose={onClose} onRestored={() => {}} />);
    await screen.findByText("회의");
    const dialog = screen.getByRole("dialog", { name: "휴지통" });
    fireEvent.click(screen.getAllByRole("button", { name: "영구 삭제" })[0]);
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByText(/되돌릴 수 없습니다/)).toBeNull();
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });
});
