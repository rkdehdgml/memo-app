import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ createNote: vi.fn(), writeNote: vi.fn(), exportText: vi.fn(), trashEntry: vi.fn() }));
const save = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/plugin-dialog", () => ({ save }));
vi.mock("../api", async (orig) => ({ ...(await orig<typeof import("../api")>()), api }));

import { clearFailed, listFailed, rememberFailed, takeFailed } from "../editor/drafts";
import { FailedDraftsDialog } from "./FailedDraftsDialog";

const DOC = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "잃으면 안 되는 글" }] }] };

beforeEach(() => {
  for (const p of listFailed()) clearFailed(p);
  api.createNote.mockReset().mockImplementation(async (parent: string, name: string) => (parent ? `${parent}/${name}.note.json` : `${name}.note.json`));
  api.writeNote.mockReset().mockResolvedValue(undefined);
  api.trashEntry.mockReset().mockResolvedValue(undefined);
});

describe("FailedDraftsDialog", () => {
  it("저장하지 못한 초안이 없으면 안내만 보인다", () => {
    render(<FailedDraftsDialog onClose={() => {}} onRecovered={() => {}} />);
    expect(screen.getByText("저장하지 못한 입력이 없습니다.")).toBeInTheDocument();
  });

  it("열면 포커스가 창 안에 있어 Esc가 바로 먹는다", () => {
    render(<FailedDraftsDialog onClose={() => {}} onRecovered={() => {}} />);
    expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true);
  });

  it("초안마다 경로를 보이고, 새 메모로 복구하면 그 내용을 새 메모에 쓰고 초안을 지운다", async () => {
    rememberFailed("개인/원본.note.json", DOC);
    const onRecovered = vi.fn();
    render(<FailedDraftsDialog onClose={() => {}} onRecovered={onRecovered} />);
    expect(screen.getByText("개인/원본.note.json")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "새 메모로 복구" }));
    await waitFor(() => expect(onRecovered).toHaveBeenCalledWith("개인/원본 (복구).note.json"));
    expect(api.createNote).toHaveBeenCalledWith("개인", "원본 (복구)", DOC);
    expect(takeFailed("개인/원본.note.json")).toBeUndefined();
  });

  it("원래 폴더가 없어졌으면 최상위에 복구한다", async () => {
    rememberFailed("사라진폴더/a.note.json", DOC);
    api.createNote.mockImplementationOnce(async () => {
      throw "항목을 찾을 수 없습니다";
    });
    const onRecovered = vi.fn();
    render(<FailedDraftsDialog onClose={() => {}} onRecovered={onRecovered} />);
    fireEvent.click(screen.getByRole("button", { name: "새 메모로 복구" }));
    await waitFor(() => expect(onRecovered).toHaveBeenCalledWith("a (복구).note.json"));
    expect(api.createNote).toHaveBeenLastCalledWith("", "a (복구)", DOC);
  });

  it("복구가 진행 중이면 창을 다시 열어도 두 번 쓰지 않고, 그 사이 생긴 더 최신 초안은 지우지 않는다", async () => {
    rememberFailed("a.note.json", DOC);
    let finish!: () => void;
    api.createNote.mockImplementationOnce(() => new Promise<string>((r) => { finish = () => r("a (복구).note.json"); }));
    const first = render(<FailedDraftsDialog onClose={() => {}} onRecovered={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "새 메모로 복구" }));
    await waitFor(() => expect(api.createNote).toHaveBeenCalledTimes(1));
    first.unmount();
    render(<FailedDraftsDialog onClose={() => {}} onRecovered={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "새 메모로 복구" }));
    await new Promise((r) => setTimeout(r, 20));
    expect(api.createNote).toHaveBeenCalledTimes(1);
    const newer = { type: "doc", content: [] };
    rememberFailed("a.note.json", newer);
    finish();
    await new Promise((r) => setTimeout(r, 20));
    expect(takeFailed("a.note.json")).toEqual({ doc: newer });
  });

  it("제목이 길어도 이름 제한(200단위) 안으로 줄여 복구한다", async () => {
    const long = "가".repeat(197) + "😀a"; // 200단위, 197번째 뒤에 짝(surrogate) 문자
    rememberFailed(long + ".note.json", DOC);
    render(<FailedDraftsDialog onClose={() => {}} onRecovered={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "새 메모로 복구" }));
    await waitFor(() => expect(api.createNote).toHaveBeenCalled());
    const name = api.createNote.mock.calls[0][1] as string;
    expect(name.length).toBeLessThanOrEqual(200);
    expect(name.endsWith(" (복구)")).toBe(true);
    expect(/[\ud800-\udbff](?![\udc00-\udfff])/.test(name)).toBe(false);
  });

  it("Tab·Shift+Tab은 창 안에서 순환한다", () => {
    rememberFailed("a.note.json", DOC);
    render(<FailedDraftsDialog onClose={() => {}} onRecovered={() => {}} />);
    const close = screen.getByRole("button", { name: "닫기" });
    const last = screen.getByRole("button", { name: "버리기" });
    last.focus();
    fireEvent.keyDown(last, { key: "Tab" });
    expect(document.activeElement).toBe(close);
    fireEvent.keyDown(close, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(last);
  });

  it("따로 보관된 초안은 원래 경로 이름으로 보이고 그 이름으로 복구한다", async () => {
    rememberFailed("개인/b.note.json", DOC, { type: "doc" });
    takeFailed("개인/b.note.json", { type: "doc", content: [] });
    render(<FailedDraftsDialog onClose={() => {}} onRecovered={() => {}} />);
    expect(screen.getByText("개인/b.note.json")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "새 메모로 복구" }));
    await waitFor(() => expect(api.createNote).toHaveBeenCalledWith("개인", "b (복구)", DOC));
  });

  it("누른 버튼이 비활성화돼 포커스가 후보 밖에 있어도 Tab은 창 안에 남는다", () => {
    rememberFailed("a.note.json", DOC);
    render(<FailedDraftsDialog onClose={() => {}} onRecovered={() => {}} />);
    const btn = screen.getByRole("button", { name: "새 메모로 복구" }) as HTMLButtonElement;
    btn.focus();
    btn.setAttribute("tabindex", "-1");
    expect(fireEvent.keyDown(btn, { key: "Tab" })).toBe(false); // 기본 이동을 막는다
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "닫기" }));
  });

  it("저장소에 쓸 수 없어도 다른 곳의 파일로 내보낼 수 있고, 초안은 그대로 남긴다", async () => {
    rememberFailed("a.note.json", DOC);
    save.mockReset().mockResolvedValue("E:/out/a.md");
    api.exportText.mockReset().mockResolvedValueOnce("s").mockResolvedValueOnce(null);
    render(<FailedDraftsDialog onClose={() => {}} onRecovered={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "파일로 저장" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("다른 이름");
    expect(listFailed()).toHaveLength(1);
    await waitFor(() => expect(screen.getByRole("button", { name: "파일로 저장" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "파일로 저장" }));
    expect(await screen.findByText(/파일로 저장했습니다/)).toBeInTheDocument();
    expect(listFailed()).toHaveLength(1); // 마크다운은 손실이 있을 수 있어 초안을 지우지 않는다
    const content = api.exportText.mock.calls[1][1] as string;
    // 파일 끝에 원본(JSON)이 그대로 들어 있어 손실 없이 되살릴 수 있다.
    expect(JSON.parse(content.slice(content.indexOf("<!-- note-doc") + "<!-- note-doc".length, content.lastIndexOf("-->")))).toEqual(DOC);
  });

  it("마크다운과 원본을 합쳐 50MiB를 넘으면 원본만 저장한다", async () => {
    const text = "a>".repeat(13 * 1024 * 1024);
    rememberFailed("a.note.json", { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });
    save.mockReset().mockResolvedValue("E:/out/a.md");
    api.exportText.mockReset().mockResolvedValue(null);
    render(<FailedDraftsDialog onClose={() => {}} onRecovered={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "파일로 저장" }));
    await waitFor(() => expect(api.exportText).toHaveBeenCalled(), { timeout: 10_000 });
    const content = api.exportText.mock.calls[0][1] as string;
    expect(content.length).toBeLessThan(50 * 1024 * 1024);
    expect((JSON.parse(content) as { type: string }).type).toBe("doc"); // 넘으면 원본 JSON만
  }, 30_000);

  it("주석으로 감싸면 상한을 넘는 초안은 원본 JSON만 그대로 저장한다", async () => {
    const doc = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "-->".repeat(12 * 1024 * 1024) }] }] };
    rememberFailed("a.note.json", doc);
    save.mockReset().mockResolvedValue("E:/out/a.md");
    api.exportText.mockReset().mockResolvedValue(null);
    render(<FailedDraftsDialog onClose={() => {}} onRecovered={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "파일로 저장" }));
    await waitFor(() => expect(api.exportText).toHaveBeenCalled(), { timeout: 20_000 });
    expect((api.exportText.mock.calls[0][1] as string) === JSON.stringify(doc)).toBe(true);
  }, 60_000);

  it("복구는 본문이 담긴 새 메모를 한 번의 요청으로 만든다(따로 쓰거나 치우지 않는다)", async () => {
    rememberFailed("again.note.json", DOC);
    render(<FailedDraftsDialog onClose={() => {}} onRecovered={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "새 메모로 복구" }));
    await waitFor(() => expect(listFailed()).toEqual([]));
    expect(api.createNote).toHaveBeenCalledWith("", "again (복구)", DOC);
    expect(api.writeNote).not.toHaveBeenCalled();
  });

  it("원래 폴더에 쓸 수 없는 오류면 최상위로 옮기지 않고 알린다", async () => {
    rememberFailed("잠긴/a.note.json", DOC);
    api.createNote.mockRejectedValue("파일 작업에 실패했습니다: 액세스가 거부되었습니다");
    render(<FailedDraftsDialog onClose={() => {}} onRecovered={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "새 메모로 복구" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("액세스");
    expect(api.createNote).toHaveBeenCalledTimes(1);
    expect(listFailed()).toHaveLength(1);
  });

  it("복구가 실패하면 초안을 지우지 않고 오류를 보인다", async () => {
    rememberFailed("a.note.json", DOC);
    api.createNote.mockReset().mockRejectedValue("디스크 가득");
    render(<FailedDraftsDialog onClose={() => {}} onRecovered={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "새 메모로 복구" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("디스크 가득");
    expect(listFailed()).toEqual(["a.note.json"]);
  });

  it("버리기는 확인을 거쳐야 하고, 확인 전에는 초안이 남는다", async () => {
    rememberFailed("a.note.json", DOC);
    render(<FailedDraftsDialog onClose={() => {}} onRecovered={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "버리기" }));
    expect(listFailed()).toEqual(["a.note.json"]);
    fireEvent.click(screen.getByRole("button", { name: "버리기 확인" }));
    await waitFor(() => expect(listFailed()).toEqual([]));
    expect(screen.getByText("저장하지 못한 입력이 없습니다.")).toBeInTheDocument();
  });

  it("Esc로 닫는다(버리기 확인 중이면 확인만 닫는다)", () => {
    rememberFailed("a.note.json", DOC);
    const onClose = vi.fn();
    render(<FailedDraftsDialog onClose={onClose} onRecovered={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "버리기" }));
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });
});
