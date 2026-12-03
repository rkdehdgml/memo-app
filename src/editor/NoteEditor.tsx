import type { Editor, JSONContent } from "@tiptap/core";
import { EditorContent, useEditor } from "@tiptap/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, errMessage, type NoteFile } from "../api";
import { FLUSH_EVENT, type FlushDetail } from "../flush";
import { titleOf } from "../tree";
import { setActiveEditor } from "./activeEditor";
import { clearFailed, rememberFailed, takeFailed, trackSave, waitForSaves } from "./drafts";
import { buildExtensions, checkDoc } from "./extensions";
import { filterSlashItems, type SlashItem } from "./slashItems";
import { useAutosave, type SaveStatus } from "./useAutosave";
import { TableToolbar } from "./TableToolbar";
import { placeMenu } from "./placeMenu";

export interface EditorStatus { state: SaveStatus | "loading" | "blocked"; chars: number }

interface Props {
  path: string;
  onTitleChange?: (title: string) => void;
  onStatus?: (s: EditorStatus) => void;
  /** 테스트에서만 바꾼다. */
  autosaveDelayMs?: number;
}

const BLOCKED_MESSAGE = "이 메모를 읽을 수 없어 편집을 막았습니다. 파일은 그대로 있습니다.";

function textOf(n: JSONContent): string {
  return (n.text ?? "") + (n.content ?? []).map(textOf).join("");
}

/** 제목은 문서의 첫 제목 1, 없으면 파일 이름. */
function titleFrom(doc: JSONContent, path: string): string {
  const h1 = (doc.content ?? []).find((n) => n.type === "heading" && n.attrs?.level === 1);
  return (h1 && textOf(h1).trim()) || titleOf(path);
}

const countChars = (editor: Editor) => editor.getText().replace(/\s/g, "").length;

function blockLinkNavigation(_view: unknown, e: Event): boolean {
  if ((e.target as HTMLElement | null)?.closest?.("a")) {
    e.preventDefault();
    return true;
  }
  return false;
}

type Loaded = { path: string; note: NoteFile; restored: boolean; base: unknown; parked: boolean } | { path: string; error: string };

export function NoteEditor({ path, onTitleChange, onStatus, autosaveDelayMs }: Props) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      // 방금 닫은 같은 메모의 저장이 끝나기 전에 읽으면 오래된 내용을 보게 된다.
      await waitForSaves(path);
      if (cancelled) return;
      const note = await api.readNote(path);
      if (cancelled) return;
      const problem = checkDoc(note.doc);
      if (problem) {
        setLoaded({ path, error: `지원하지 않는 형식의 내용이 있습니다 (${problem})` });
        return;
      }
      // 닫을 때 저장하지 못한 초안이 있으면 파일보다 우선해 되살리고 다시 저장한다.
      // 그 사이 파일이 밖에서 바뀌었으면 초안으로 덮지 않고 따로 보관한다.
      const draft = takeFailed(path, note.doc);
      const restored = draft !== undefined && !draft.parked;
      setLoaded({ path, note: draft && !draft.parked ? { ...note, doc: draft.doc } : note, restored, base: note.doc, parked: draft?.parked === true });
    })().catch((e) => !cancelled && setLoaded({ path, error: errMessage(e) }));
    return () => {
      cancelled = true;
    };
  }, [path]);

  const current = loaded && loaded.path === path ? loaded : null;
  const blocked = current !== null && "error" in current;
  const waiting = current === null;

  useEffect(() => {
    if (waiting) onStatus?.({ state: "loading", chars: 0 });
    else if (blocked) onStatus?.({ state: "blocked", chars: 0 });
  }, [waiting, blocked, onStatus]);

  if (waiting) return <div className="page"><p className="empty">불러오는 중…</p></div>;
  if ("error" in current) {
    return (
      <div className="page">
        <div className="editor-error" role="alert">
          <strong>{BLOCKED_MESSAGE}</strong>
          <span>{current.error}</span>
        </div>
      </div>
    );
  }
  return (
    <LoadedEditor key={path} path={path} note={current.note} restored={current.restored} base={current.base} parked={current.parked} onTitleChange={onTitleChange} onStatus={onStatus} autosaveDelayMs={autosaveDelayMs} />
  );
}

interface Slash { query: string; from: number; to: number; left: number; top: number; maxHeight: number }

function detectSlash(editor: Editor, dismissedAt: number | null): Slash | null {
  const sel = editor.state.selection;
  if (!sel.empty) return null;
  const { $from } = sel;
  if ($from.parent.type.name === "codeBlock" || !$from.parent.isTextblock) return null;
  const before = $from.parent.textBetween(0, $from.parentOffset, undefined, "￼");
  const m = /(?:^|\s)\/([^\s/]*)$/.exec(before);
  if (!m) return null;
  const from = sel.from - m[1].length - 1;
  if (from === dismissedAt) return null;
  if (filterSlashItems(m[1]).length === 0) return null;
  const at = caretMenuPos(editor);
  if (!at.visible) return null;
  return { query: m[1], from, to: sel.from, left: at.left, top: at.top, maxHeight: at.maxHeight };
}

function caretMenuPos(editor: Editor) {
  const c = editor.view.coordsAtPos(editor.state.selection.from);
  // 입력 위치가 본문 스크롤 영역(.page) 밖이면 보이지 않는 줄에 Enter가 먹지 않게 메뉴를 쓰지 않는다. 영역 크기를 못 구하면(0) 검사하지 않는다.
  const page = editor.view.dom.closest(".page")?.getBoundingClientRect();
  const visible = !(page && page.height > 0 && (c.bottom < page.top || c.top > page.bottom || c.right < page.left || c.left > page.right));
  return { ...placeMenu(c, 240, 280, { width: window.innerWidth, height: window.innerHeight }), visible };
}

function LoadedEditor({ path, note, restored, base, parked, onTitleChange, onStatus, autosaveDelayMs }: Props & { note: NoteFile; restored: boolean; base: unknown; parked: boolean }) {
  const onDisk = useRef(base); // 마지막으로 확인한 파일 본문
  const save = useCallback(
    async (doc: unknown) => {
      await api.writeNote(path, titleFrom(doc as JSONContent, path), doc, onDisk.current);
      onDisk.current = doc;
      clearFailed(path);
    },
    [path],
  );
  const { schedule, flush, getPending, status } = useAutosave({ delayMs: autosaveDelayMs ?? 1000, save });
  const [chars, setChars] = useState(0);
  const [slash, setSlash] = useState<Slash | null>(null);
  const [index, setIndex] = useState(0);
  const slashRef = useRef<Slash | null>(null);
  const indexRef = useRef(0);
  const dismissed = useRef<number | null>(null);
  const editorRef = useRef<Editor | null>(null);
  slashRef.current = slash;
  indexRef.current = index;

  const refreshSlash = useCallback((editor: Editor) => {
    const next = detectSlash(editor, dismissed.current);
    if (next === null) dismissed.current = null;
    setSlash(next);
    setIndex(0);
  }, []);

  const choose = useCallback((editor: Editor, item: SlashItem) => {
    const s = slashRef.current;
    if (s) editor.chain().focus().deleteRange({ from: s.from, to: s.to }).run();
    item.run(editor);
    setSlash(null);
  }, []);

  const editor = useEditor({
    extensions: buildExtensions(),
    content: note.doc as JSONContent,
    editorProps: {
      handleDOMEvents: {
        // 링크를 누르거나(가운데 클릭 포함) 끌어도 앱 안에서 이동하지 않는다(외부 이동 금지).
        click: blockLinkNavigation,
        auxclick: blockLinkNavigation,
        dragstart: blockLinkNavigation,
      },
      handleKeyDown: (_view, e) => {
        const s = slashRef.current;
        const ed = editorRef.current;
        if (!s || !ed) return false;
        const items = filterSlashItems(s.query);
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          const d = e.key === "ArrowDown" ? 1 : -1;
          setIndex((indexRef.current + d + items.length) % items.length);
          return true;
        }
        if (e.key === "Enter" || e.key === "Tab") {
          const item = items[indexRef.current] ?? items[0];
          if (item) choose(ed, item);
          return true;
        }
        if (e.key === "Escape") {
          dismissed.current = s.from;
          setSlash(null);
          return true;
        }
        return false;
      },
    },
    onCreate: ({ editor: ed }) => setChars(countChars(ed)),
    onUpdate: ({ editor: ed }) => {
      const json = ed.getJSON();
      schedule(json);
      setChars(countChars(ed));
      onTitleChange?.(titleFrom(json, path));
      refreshSlash(ed);
    },
    onSelectionUpdate: ({ editor: ed }) => refreshSlash(ed),
  });
  editorRef.current = editor;

  useEffect(() => {
    onTitleChange?.(titleFrom(note.doc as JSONContent, path));
  }, [note, path, onTitleChange]);

  useEffect(() => {
    onStatus?.({ state: status, chars });
  }, [status, chars, onStatus]);

  useEffect(() => {
    if (!editor) return;
    setActiveEditor(editor);
    return () => setActiveEditor(null, editor);
  }, [editor]);

  // 닫기 전에 저장하지 못했던 초안을 되살렸다면 곧바로 다시 저장하도록 예약한다.
  useEffect(() => {
    if (restored) schedule(note.doc);
    // 한 번만 실행한다(note·restored는 이 편집기가 만들어질 때 값으로 고정).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 창을 숨기거나 끝내기 전(note:flush)과 이 메모를 닫을 때 저장 안 된 입력을 먼저 저장한다.
  // 닫을 때의 저장은 추적해 두어, 같은 메모를 바로 다시 열면 끝난 뒤 읽고, 실패하면 초안을 되살린다.
  useEffect(() => {
    const onFlush = (e: Event) => (e as CustomEvent<FlushDetail>).detail.waits.push(flush());
    window.addEventListener(FLUSH_EVENT, onFlush);
    return () => {
      window.removeEventListener(FLUSH_EVENT, onFlush);
      trackSave(
        path,
        flush().then((ok) => {
          const draft = getPending();
          if (!ok && draft !== null) rememberFailed(path, draft, onDisk.current);
        }),
      );
    };
  }, [flush, getPending, path]);

  // 창 크기·본문 스크롤·본문 폭(사이드바 접기)이 바뀌면 열린 블록 메뉴를 커서 위치로 다시 배치한다(닫지 않는다: `/` 입력 직후의 자동 스크롤에도 메뉴가 남아야 한다).
  useEffect(() => {
    if (!editor) return;
    const reposition = () => {
      if (!slashRef.current) return;
      try {
        const at = caretMenuPos(editor);
        if (!at.visible) {
          setSlash(null);
          return;
        }
        setSlash((cur) => (cur && (cur.left !== at.left || cur.top !== at.top || cur.maxHeight !== at.maxHeight) ? { ...cur, left: at.left, top: at.top, maxHeight: at.maxHeight } : cur));
      } catch {
        setSlash(null); // 좌표를 못 구하면(편집기 해제 중 등) 낡은 위치에 두지 않고 닫는다
      }
    };
    // scroll은 버블링하지 않아 캡처로 듣는다. 메뉴 안의 스크롤은 위치와 무관하다.
    const onScroll = (e: Event) => {
      if (!(e.target instanceof Element && e.target.closest(".slash-menu"))) reposition();
    };
    // 메뉴 막대 등 편집기 밖을 누르면 블록 메뉴를 닫는다(두 메뉴가 겹쳐 엉뚱한 항목이 눌리지 않게). 편집기의 선택은 그대로 둔다.
    const onDown = (e: MouseEvent) => {
      if (!(e.target instanceof Element)) return;
      if (e.target.closest(".slash-menu") || editor.view.dom.contains(e.target)) return;
      setSlash(null);
    };
    document.addEventListener("mousedown", onDown, true);
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", onScroll, true);
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(reposition);
    ro?.observe(editor.view.dom);
    return () => {
      document.removeEventListener("mousedown", onDown, true);
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", onScroll, true);
      ro?.disconnect();
    };
  }, [editor]);

  // 방향키·호버로 고른 항목이 바뀔 때만 메뉴 안에서 보이게 스크롤한다(저장 상태 변화 같은 다시 그리기에는 반응하지 않는다).
  useEffect(() => {
    if (slash) document.querySelector(".slash-item.on")?.scrollIntoView?.({ block: "nearest" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, slash !== null, slash?.maxHeight]); // 높이가 줄어도 고른 항목이 가려지지 않게 다시 맞춘다

  const items = slash ? filterSlashItems(slash.query) : [];
  return (
    <div className="page">
      {parked && (
        <div className="banner" role="status">
          <span>파일이 밖에서 바뀌어, 저장하지 못했던 입력은 따로 보관했습니다. 도구 &gt; 저장하지 못한 입력에서 확인하세요.</span>
        </div>
      )}
      <EditorContent editor={editor} className="editor" />
      {editor && <TableToolbar editor={editor} />}
      {slash && editor && items.length > 0 && (
        <div className="slash-menu" role="listbox" aria-label="블록 메뉴" style={{ left: slash.left, top: slash.top, maxHeight: slash.maxHeight }}>
          <div className="slash-group">기본 블록</div>
          {items.map((it, i) => (
            <div
              key={it.id}
              role="option"
              aria-selected={i === index}
              className={i === index ? "slash-item on" : "slash-item"}
              onMouseDown={(e) => {
                e.preventDefault();
                choose(editor, it);
              }}
              onMouseEnter={() => setIndex(i)}
            >
              <span className="slash-icon" aria-hidden="true">{it.icon}</span>
              <span>{it.title}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
