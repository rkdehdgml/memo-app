import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { api, errMessage, type ModeName, type Settings, type ThemeName, type TreeNode } from "./api";
import { MenuBar } from "./components/MenuBar";
import { Sidebar, type CreateKind } from "./components/Sidebar";
import { StatusBar } from "./components/StatusBar";
import { save } from "@tauri-apps/plugin-dialog";
import { SettingsDialog, type SettingsTab } from "./components/SettingsDialog";
import { docToMarkdown } from "./markdown";
import { FailedDraftsDialog } from "./components/FailedDraftsDialog";
import { listFailed } from "./editor/drafts";
import { ConfirmOverwrite } from "./components/ConfirmOverwrite";
import { LinkDialog } from "./components/LinkDialog";
import { SearchPanel } from "./components/SearchPanel";
import { TrashDialog } from "./components/TrashDialog";
import { PANEL_ID, TabBar, tabId } from "./components/TabBar";
import { getActiveEditor } from "./editor/activeEditor";
import { NoteEditor, type EditorStatus } from "./editor/NoteEditor";
import { FLUSH_EVENT, flushAll, type FlushDetail } from "./flush";
import { MENUS, matchesShortcut } from "./menuItems";
import { connectTray } from "./trayBridge";
import { createSessionSaver, loadSession } from "./session";
import { createSettingsWriter } from "./settingsQueue";
import { tabsReducer } from "./tabs";
import { applyTheme } from "./theme/tokens";
import { parentOf, pathChain, titleOf } from "./tree";
import { FormatToolbar } from "./components/FormatToolbar";

/** 저장 안 된 입력 때문에 작업을 멈출 때 보이는 안내. */
const UNSAVED = "저장하지 못한 입력이 있어 작업을 중단했습니다. 잠시 후 다시 시도하세요.";

const STATUS_TEXT: Record<EditorStatus["state"], string> = {
  loading: "불러오는 중…",
  saved: "저장됨",
  dirty: "저장 대기 중…",
  saving: "저장 중…",
  error: "저장하지 못했습니다 · 입력하면 다시 시도합니다",
  blocked: "읽기 전용(편집을 막았습니다)",
};
const statusText = (s: EditorStatus | null) => (s ? STATUS_TEXT[s.state] : "준비됨");

/** 전역 단축키로 가로채지 않는 항목: 편집기가 직접 처리한다(Ctrl+B/I/U/Z/Y 등). */
// 링크(Ctrl+K)는 편집기에 단축키가 없어 전역에서 처리한다.
const EDITOR_OWNED = /^(edit|fmt)\.(?!link$)/;
const SHORTCUTS = MENUS.flatMap((m) => m.items).flatMap((it) => (it !== "-" && it.shortcut && !EDITOR_OWNED.test(it.id) ? [{ id: it.id, shortcut: it.shortcut }] : []));

/** 폴더 이름 바꾸기·삭제 때 펼침 상태의 경로를 맞춘다. */
const remap = (set: Set<string>, from: string, to: string | null) =>
  new Set([...set].flatMap((p) => (p === from || p.startsWith(`${from}/`) ? (to === null ? [] : [to + p.slice(from.length)]) : [p])));

export default function App() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [tree, setTree] = useState<TreeNode[] | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [tabs, dispatch] = useReducer(tabsReducer, { open: [], active: null });
  const [restored, setRestored] = useState(false);
  const [sidebar, setSidebar] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editorStatus, setEditorStatus] = useState<EditorStatus | null>(null);
  const [selectedFolder, setSelectedFolder] = useState("");
  const [creating, setCreating] = useState<{ kind: CreateKind; parent: string } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [panel, setPanel] = useState<"search" | "trash" | "settings" | "link" | "drafts" | "overwrite" | null>(null);
  /** 저장 안 된 입력을 모두 저장한다. 못 하면 그 초안을 복구·폐기할 수 있는 창을 연다. */
  const flushOrExplain = useCallback(async () => {
    if (await flushAll()) return true;
    if (listFailed().length > 0) setPanel("drafts");
    return false;
  }, []);
  const [pendingExport, setPendingExport] = useState<{ dest: string; content: string; seen: string } | null>(null);
  const linkTarget = useRef<ReturnType<typeof getActiveEditor>>(null);
  const linkEditor = () => (linkTarget.current && !linkTarget.current.isDestroyed ? linkTarget.current : null);
  const [notice, setNotice] = useState<string | null>(null);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("location");

  const writer = useRef<ReturnType<typeof createSettingsWriter> | null>(null);
  const lastSession = useRef("");

  const fail = useCallback((e: unknown) => setError(errMessage(e)), []);

  // 트레이·창 닫기와의 연결: 숨기거나 끝내기 전에 저장하고, 저장하지 못해 종료가 막히면 알린다.
  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) return; // 브라우저·테스트에는 Tauri가 없다
    let off: (() => void) | undefined;
    let gone = false;
    void connectTray(() => {
      setError("저장하지 못한 입력이 있어 종료하지 않았습니다. 잠시 후 다시 시도하세요.");
      if (listFailed().length > 0) setPanel("drafts");
    }).then((f) => {
      if (gone) f();
      else off = f;
    });
    return () => {
      gone = true;
      off?.();
    };
  }, []);

  const saver = useMemo(
    () =>
      createSessionSaver(
        async (s) => {
          await writer.current?.update((cur) => ({ ...cur, session: { open: s.open, active: s.active } }));
        },
        500,
        (e) => setError(errMessage(e)),
      ),
    [],
  );

  const reloadTree = useCallback(async () => {
    try {
      setTree(await api.listTree());
    } catch (e) {
      fail(e);
    }
  }, [fail]);

  useEffect(() => {
    api.getSettings().then((s) => {
      writer.current = createSettingsWriter(s, api.setSettings);
      setSettings(s);
    }, fail);
    void reloadTree();
  }, [fail, reloadTree]);

  useEffect(() => (settings ? applyTheme(settings) : undefined), [settings]);

  // 설정과 목록이 모두 준비되면 한 번만 탭을 복원한다. 목록을 못 읽었으면 복원도 저장도 하지 않는다(저장된 세션 보존).
  useEffect(() => {
    if (restored || !settings || !tree) return;
    const state = loadSession(settings, tree);
    lastSession.current = JSON.stringify(state);
    dispatch({ type: "restoreInitial", state });
    if (state.active) setSelectedFolder(parentOf(state.active));
    setExpanded((prev) => new Set([...prev, ...pathChain(parentOf(state.active ?? ""))]));
    setRestored(true);
  }, [restored, settings, tree]);

  useEffect(() => {
    if (!restored) return;
    const json = JSON.stringify(tabs);
    if (json === lastSession.current) return;
    lastSession.current = json;
    saver.save(tabs);
  }, [tabs, restored, saver]);

  // 창을 숨기거나 끝내기 전(note:flush)과 화면을 닫을 때 세션도 함께 저장한다.
  useEffect(() => {
    const onFlush = (e: Event) => (e as CustomEvent<FlushDetail>).detail.waits.push(saver.flush());
    window.addEventListener(FLUSH_EVENT, onFlush);
    return () => {
      window.removeEventListener(FLUSH_EVENT, onFlush);
      void saver.flush();
    };
  }, [saver]);

  const patch = useCallback(
    (p: Partial<Settings> | ((s: Settings) => Partial<Settings>)) => {
      // 함수는 쓰기 대기열 안에서 가장 최근 값으로 계산해, 빠른 연타도 누적된다.
      writer.current?.update((s) => ({ ...s, ...(typeof p === "function" ? p(s) : p) })).then((saved) => {
        setError(null);
        setSettings(saved);
      }, fail);
    },
    [fail],
  );

  const openNote = useCallback((path: string) => {
    dispatch({ type: "open", path });
    setSelectedFolder(parentOf(path));
  }, []);

  const toggle = useCallback((path: string) => {
    setSelectedFolder(path);
    setExpanded((prev) => {
      const next = new Set(prev);
      if (!next.delete(path)) next.add(path);
      return next;
    });
  }, []);

  const startCreate = useCallback((kind: CreateKind, parent: string) => {
    setRenaming(null);
    setInlineError(null);
    setCreating({ kind, parent });
    setSidebar(true);
    setExpanded((prev) => new Set([...prev, ...pathChain(parent)]));
  }, []);

  const submitCreate = useCallback(
    async (name: string) => {
      if (!creating) return;
      try {
        const path = await (creating.kind === "note" ? api.createNote(creating.parent, name) : api.createFolder(creating.parent, name));
        setCreating(null);
        setInlineError(null);
        await reloadTree();
        if (creating.kind === "note") openNote(path);
        else setSelectedFolder(path);
      } catch (e) {
        setInlineError(errMessage(e));
      }
    },
    [creating, reloadTree, openNote],
  );

  const submitRename = useCallback(
    async (path: string, name: string) => {
      try {
        if (!(await flushOrExplain())) throw new Error(UNSAVED); // 저장 안 된 입력이 남으면 이름을 바꾸지 않는다
        const to = await api.renameEntry(path, name);
        setRenaming(null);
        setInlineError(null);
        if (to !== path) {
          dispatch({ type: "rename", from: path, to });
          setExpanded((prev) => remap(prev, path, to));
          setSelectedFolder((cur) => (cur === path || cur.startsWith(`${path}/`) ? to + cur.slice(path.length) : cur));
        }
        await reloadTree();
      } catch (e) {
        setInlineError(errMessage(e));
      }
    },
    [reloadTree],
  );

  const deleteEntry = useCallback(
    async (path: string) => {
      try {
        if (!(await flushOrExplain())) throw new Error(UNSAVED); // 저장 안 된 입력이 남으면 지우지 않는다
        await api.trashEntry(path);
        dispatch({ type: "remove", path });
        setExpanded((prev) => remap(prev, path, null));
        setSelectedFolder((cur) => (cur === path || cur.startsWith(`${path}/`) ? parentOf(path) : cur));
        await reloadTree();
      } catch (e) {
        fail(e);
      }
    },
    [reloadTree, fail],
  );

  const openSettings = useCallback((tab: SettingsTab) => {
    setSettingsTab(tab);
    setPanel("settings");
  }, []);

  const moving = useRef(false);
  /** 저장 위치 변경: 저장 안 된 입력을 먼저 저장하고, 복사가 끝나면 설정과 목록을 새 위치로 맞춘다. */
  const changeDir = useCallback(
    async (dir: string) => {
      // 설정 창을 닫았다 다시 열어도 한 번에 하나만 바꾼다(응답이 뒤섞이면 화면이 옛 위치로 돌아간다).
      if (moving.current) throw new Error("이미 저장 위치를 바꾸는 중입니다. 끝난 뒤 다시 하세요");
      moving.current = true;
      try {
        if (!(await flushOrExplain())) throw new Error(UNSAVED);
        const moved = await api.changeNotesDir(dir);
        const saved = await writer.current?.adopt({ notesDir: moved.notesDir });
        setSettings(saved ?? moved);
        await reloadTree();
      } finally {
        moving.current = false;
      }
    },
    [reloadTree],
  );

  const toggleAutostart = useCallback(
    async (on: boolean) => {
      await api.setAutostart(on); // 실제 등록이 성공한 뒤에만 설정 값을 바꾼다
      patch({ autostart: on });
    },
    [patch],
  );

  /** 백업 복원: 열린 탭을 모두 닫아(디스크 내용이 바뀌므로 낡은 편집 내용이 덮어쓰지 못하게) 복원하고 목록을 다시 읽는다. */
  const restoreBackup = useCallback(
    async (id: string) => {
      if (!(await flushOrExplain())) throw new Error(UNSAVED);
      dispatch({ type: "restore", state: { open: [], active: null } });
      await api.restoreBackup(id);
      await reloadTree();
    },
    [reloadTree],
  );

  /** 내보낸다. 이미 파일이 있거나 확인한 뒤 바뀌었으면 쓰지 않고 (다시) 덮어쓰기를 묻는다. */
  const writeExport = useCallback(async (dest: string, content: string, approved: string | null) => {
    const seen = await api.exportText(dest, content, approved);
    if (seen !== null) {
      setPendingExport({ dest, content, seen });
      setPanel("overwrite");
    }
  }, []);

  const exportMarkdown = useCallback(async () => {
    const ed = getActiveEditor();
    if (!ed || !tabs.active) return;
    try {
      const dest = await save({ title: "마크다운으로 내보내기", defaultPath: `${titleOf(tabs.active)}.md`, filters: [{ name: "마크다운", extensions: ["md"] }] });
      if (!dest) return;
      const content = docToMarkdown(ed.getJSON());
      await writeExport(dest, content, null);
    } catch (e) {
      fail(e);
    }
  }, [tabs.active, fail, writeExport]);

  const handlers = useMemo<Record<string, () => void>>(() => {
    const theme = (t: ThemeName) => () => patch({ theme: t });
    const mode = (m: ModeName) => () => patch({ mode: m });
    const size = (d: number) => () => patch((s) => ({ fontSize: Math.min(40, Math.max(10, s.fontSize + d)) }));
    // 서식·편집 명령은 열린 메모가 있을 때만 연결한다(막힌 메모는 편집기가 없어 아무 일도 하지 않는다).
    const ed = (run: (e: NonNullable<ReturnType<typeof getActiveEditor>>) => void) => () => {
      const e = getActiveEditor();
      if (e) run(e);
    };
    const editing: Record<string, () => void> = tabs.active
      ? {
          "file.save": () => void flushAll(),
          "file.exportMd": () => void exportMarkdown(),
          "edit.undo": ed((e) => e.chain().focus().undo().run()),
          "edit.redo": ed((e) => e.chain().focus().redo().run()),
          "edit.selectAll": ed((e) => e.chain().focus().selectAll().run()),
          "edit.cut": ed((e) => { e.commands.focus(); document.execCommand("cut"); }),
          "edit.copy": ed((e) => { e.commands.focus(); document.execCommand("copy"); }),
          "fmt.h1": ed((e) => e.chain().focus().toggleHeading({ level: 1 }).run()),
          "fmt.h2": ed((e) => e.chain().focus().toggleHeading({ level: 2 }).run()),
          "fmt.h3": ed((e) => e.chain().focus().toggleHeading({ level: 3 }).run()),
          "fmt.bold": ed((e) => e.chain().focus().toggleBold().run()),
          "fmt.italic": ed((e) => e.chain().focus().toggleItalic().run()),
          "fmt.underline": ed((e) => e.chain().focus().toggleUnderline().run()),
          "fmt.highlight": ed((e) => e.chain().focus().toggleHighlight().run()),
          "fmt.alignLeft": ed((e) => e.chain().focus().setTextAlign("left").run()),
          "fmt.alignCenter": ed((e) => e.chain().focus().setTextAlign("center").run()),
          "fmt.alignRight": ed((e) => e.chain().focus().setTextAlign("right").run()),
          "fmt.alignJustify": ed((e) => e.chain().focus().setTextAlign("justify").run()),
          "fmt.bullet": ed((e) => e.chain().focus().toggleBulletList().run()),
          "fmt.todo": ed((e) => e.chain().focus().toggleTaskList().run()),
          "fmt.link": () => {
            linkTarget.current = getActiveEditor(); // 창을 여는 시점의 편집기에만 적용한다
            setPanel("link");
          },
          "fmt.table.addRow": ed((e) => e.chain().focus().addRowAfter().run()),
          "fmt.table.addCol": ed((e) => e.chain().focus().addColumnAfter().run()),
          "fmt.table.delRow": ed((e) => e.chain().focus().deleteRow().run()),
          "fmt.table.delCol": ed((e) => e.chain().focus().deleteColumn().run()),
          "fmt.table.delete": ed((e) => e.chain().focus().deleteTable().run()),
          "fmt.table": ed((e) => e.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()),
        }
      : {};
    return {
      ...editing,
      "file.newNote": () => startCreate("note", selectedFolder),
      "file.newFolder": () => startCreate("folder", selectedFolder),
      "view.sidebar": () => setSidebar((v) => !v),
      "view.formatBar": () => patch((s) => ({ formatBarHidden: !s.formatBarHidden })),
      "file.open": () => setPanel("search"),
      "file.hide": () => void api.hideToTray().catch(fail),
      "file.quit": () => void api.quitApp().catch(fail),
      "tools.settings": () => openSettings("location"),
      "tools.openDir": () => void api.openNotesDir().catch(fail),
      "tools.restoreBackup": () => openSettings("backup"),
      "help.about": () => openSettings("about"),
      "tools.search": () => setPanel("search"),
      "tools.trash": () => setPanel("trash"),
      "tools.drafts": () => setPanel("drafts"),
      "view.theme.paper": theme("paper"),
      "view.theme.ruled": theme("ruled"),
      "view.theme.grid": theme("grid"),
      "view.theme.plain": theme("plain"),
      "view.mode.light": mode("light"),
      "view.mode.dark": mode("dark"),
      "view.mode.system": mode("system"),
      "view.fontUp": size(1),
      "view.fontDown": size(-1),
    };
  }, [patch, tabs.active, startCreate, selectedFolder, exportMarkdown, openSettings, fail]);

  // 전역 단축키(Ctrl+N 등). 편집기가 직접 처리하는 서식·편집 키는 가로채지 않는다.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (panel) return; // 대화상자가 열려 있는 동안 배경 명령(새 메모 등)은 막는다
      for (const s of SHORTCUTS) {
        const run = handlers[s.id];
        if (run && matchesShortcut(e, s.shortcut)) {
          e.preventDefault();
          run();
          return;
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [handlers, panel]);

  // Ctrl+마우스 휠로 글자 크기를 바꾼다(WebView 기본 확대는 막는다). 휠 한 칸(100)당 1단계, 터치패드의 잔 움직임은 모아서 처리한다.
  useEffect(() => {
    let acc = 0;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      if (acc !== 0 && Math.sign(acc) !== Math.sign(e.deltaY)) acc = 0;
      acc += e.deltaY;
      const steps = Math.trunc(Math.abs(acc) / 100);
      if (steps === 0) return;
      const d = acc < 0 ? 1 : -1; // 위로 굴리면 크게
      acc -= Math.sign(acc) * steps * 100;
      patch((s) => ({ fontSize: Math.min(40, Math.max(10, s.fontSize + d * steps)) }));
    };
    window.addEventListener("wheel", onWheel, { passive: false });
    return () => window.removeEventListener("wheel", onWheel);
  }, [patch]);

  // 안내를 못 받아도 앱 사용에는 지장이 없으므로 실패는 무시한다.
  useEffect(() => {
    void Promise.resolve().then(() => api.storageNotice()).then(setNotice, () => {});
  }, []);

  return (
    <div className="app">
      <MenuBar handlers={handlers} />
      {notice && (
        <div className="banner" role="status" aria-label="저장 위치 안내">
          <span>{notice}</span>
          <button type="button" className="banner-x" aria-label="안내 닫기" onClick={() => { setNotice(null); void api.dismissStorageNotice(notice).catch(() => {}); }}>
            ×
          </button>
        </div>
      )}
      {error && (
        <div className="banner" role="alert">
          <span>{error}</span>
          <button type="button" className="banner-x" aria-label="오류 알림 닫기" onClick={() => setError(null)}>
            ×
          </button>
        </div>
      )}
      <div className="body">
        {sidebar && (
          <Sidebar
            tree={tree ?? []}
            expanded={expanded}
            activePath={tabs.active}
            onToggle={toggle}
            targetFolder={selectedFolder}
            onClearTarget={() => setSelectedFolder("")}
            onOpen={openNote}
            onNewNote={() => startCreate("note", selectedFolder)}
            onSearch={() => setPanel("search")}
            onNewFolder={() => startCreate("folder", selectedFolder)}
            creating={creating}
            renaming={renaming}
            inlineError={inlineError}
            onCreateSubmit={(n) => void submitCreate(n)}
            onCreateCancel={() => { setCreating(null); setInlineError(null); }}
            onRenameSubmit={(p, n) => void submitRename(p, n)}
            onRenameCancel={() => { setRenaming(null); setInlineError(null); }}
            onStartRename={(p) => { setCreating(null); setInlineError(null); setRenaming(p); }}
            onStartCreate={startCreate}
            onDelete={(p) => void deleteEntry(p)}
          />
        )}
        <div className="main">
          <TabBar
            tabs={tabs.open.map((path) => ({ path, title: titleOf(path) }))}
            active={tabs.active}
            onSelect={openNote}
            onClose={(path) => dispatch({ type: "close", path })}
            onNew={() => startCreate("note", selectedFolder)}
          />
          {tabs.active && <FormatToolbar handlers={handlers} hidden={!!settings?.formatBarHidden} onToggle={handlers["view.formatBar"]} />}
          {tabs.active ? (
            <div role="tabpanel" id={PANEL_ID} aria-labelledby={tabId(tabs.active)} style={{ display: "contents" }}>
              <NoteEditor key={tabs.active} path={tabs.active} onStatus={setEditorStatus} />
            </div>
          ) : (
            <div className="page">
              <p className="empty">왼쪽에서 메모를 고르거나 새 메모를 만들어 보세요.</p>
            </div>
          )}
        </div>
      </div>
      <StatusBar status={statusText(tabs.active ? editorStatus : null)} chars={tabs.active ? editorStatus?.chars : undefined} />
      {panel === "search" && (
        <SearchPanel
          onClose={() => setPanel(null)}
          onOpen={(path) => {
            setPanel(null);
            openNote(path);
            setExpanded((prev) => new Set([...prev, ...pathChain(parentOf(path))])); // 트리에서 그 메모가 보이게 폴더를 편다
          }}
        />
      )}
      {panel === "settings" && settings && (
        <SettingsDialog
          settings={settings}
          initialTab={settingsTab}
          onPatch={patch}
          onChangeDir={changeDir}
          onAutostart={toggleAutostart}
          onRestore={restoreBackup}
          onClose={() => setPanel(null)}
        />
      )}
      {panel === "link" && (
        <LinkDialog
          initial={(linkEditor()?.getAttributes("link").href as string | undefined) ?? ""}
          onClose={() => { setPanel(null); linkEditor()?.commands.focus(); }}
          onRemove={() => { linkEditor()?.chain().focus().extendMarkRange("link").unsetLink().run(); setPanel(null); }}
          onApply={(href) => {
            const e = linkEditor();
            if (e) {
              if (e.state.selection.empty && !e.isActive("link")) {
                e.chain().focus().insertContent({ type: "text", text: href, marks: [{ type: "link", attrs: { href } }] }).run();
              } else {
                e.chain().focus().extendMarkRange("link").setLink({ href }).run();
              }
            }
            setPanel(null);
          }}
        />
      )}
      {panel === "overwrite" && pendingExport && (
        <ConfirmOverwrite
          path={pendingExport.dest}
          onCancel={() => setPanel(null)}
          onConfirm={() => {
            setPanel(null);
            void writeExport(pendingExport.dest, pendingExport.content, pendingExport.seen).catch(fail);
          }}
        />
      )}
      {panel === "drafts" && <FailedDraftsDialog onClose={() => setPanel(null)} onRecovered={() => void reloadTree()} />}
      {panel === "trash" && <TrashDialog onClose={() => setPanel(null)} onRestored={() => void reloadTree()} />}
    </div>
  );
}
