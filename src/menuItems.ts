/** 상단 메뉴 구성(docs/mockups/Menus.dc.html). id는 App의 핸들러 표와 1:1로 연결한다. */
export type MenuEntry = "-" | { id: string; label: string; shortcut?: string };
export interface Menu { label: string; items: MenuEntry[] }

export const MENUS: Menu[] = [
  {
    label: "파일",
    items: [
      { id: "file.newNote", label: "새 메모", shortcut: "Ctrl+N" },
      { id: "file.newFolder", label: "새 폴더", shortcut: "Ctrl+Shift+N" },
      { id: "file.open", label: "열기…", shortcut: "Ctrl+O" },
      { id: "file.save", label: "저장", shortcut: "Ctrl+S" },
      "-",
      { id: "file.exportMd", label: "마크다운으로 내보내기…" },
      "-",
      { id: "file.hide", label: "트레이로 숨기기", shortcut: "Ctrl+W" },
      { id: "file.quit", label: "종료" },
    ],
  },
  {
    label: "편집",
    items: [
      { id: "edit.undo", label: "실행 취소", shortcut: "Ctrl+Z" },
      { id: "edit.redo", label: "다시 실행", shortcut: "Ctrl+Y" },
      "-",
      { id: "edit.cut", label: "잘라내기", shortcut: "Ctrl+X" },
      { id: "edit.copy", label: "복사", shortcut: "Ctrl+C" },
      { id: "edit.paste", label: "붙여넣기", shortcut: "Ctrl+V" },
      { id: "edit.selectAll", label: "전체 선택", shortcut: "Ctrl+A" },
    ],
  },
  {
    label: "서식",
    items: [
      { id: "fmt.h1", label: "제목 1", shortcut: "Ctrl+Alt+1" },
      { id: "fmt.h2", label: "제목 2", shortcut: "Ctrl+Alt+2" },
      { id: "fmt.h3", label: "제목 3", shortcut: "Ctrl+Alt+3" },
      "-",
      { id: "fmt.bold", label: "굵게", shortcut: "Ctrl+B" },
      { id: "fmt.italic", label: "기울임", shortcut: "Ctrl+I" },
      { id: "fmt.underline", label: "밑줄", shortcut: "Ctrl+U" },
      { id: "fmt.highlight", label: "형광펜", shortcut: "Ctrl+Shift+H" },
      { id: "fmt.link", label: "링크…", shortcut: "Ctrl+K" },
      "-",
      { id: "fmt.alignLeft", label: "왼쪽 정렬", shortcut: "Ctrl+Shift+L" },
      { id: "fmt.alignCenter", label: "가운데 정렬", shortcut: "Ctrl+Shift+E" },
      { id: "fmt.alignRight", label: "오른쪽 정렬", shortcut: "Ctrl+Shift+R" },
      { id: "fmt.alignJustify", label: "양쪽 정렬", shortcut: "Ctrl+Shift+J" },
      "-",
      { id: "fmt.bullet", label: "글머리 목록" },
      { id: "fmt.todo", label: "체크 목록" },
      "-",
      { id: "fmt.table", label: "표 삽입" },
      { id: "fmt.table.addRow", label: "표: 행 추가" },
      { id: "fmt.table.addCol", label: "표: 열 추가" },
      { id: "fmt.table.delRow", label: "표: 행 삭제" },
      { id: "fmt.table.delCol", label: "표: 열 삭제" },
      { id: "fmt.table.delete", label: "표 삭제" },
    ],
  },
  {
    label: "보기",
    items: [
      { id: "view.sidebar", label: "사이드바 보이기", shortcut: "Ctrl+\\" },
      { id: "view.formatBar", label: "서식 줄 표시/숨기기" },
      "-",
      { id: "view.theme.paper", label: "테마: 크림 종이" },
      { id: "view.theme.ruled", label: "테마: 줄노트" },
      { id: "view.theme.grid", label: "테마: 모눈 방안지" },
      { id: "view.theme.plain", label: "테마: 흰 종이(에디트플러스)" },
      "-",
      { id: "view.mode.light", label: "모드: 라이트" },
      { id: "view.mode.dark", label: "모드: 다크" },
      { id: "view.mode.system", label: "모드: 시스템" },
      "-",
      { id: "view.fontUp", label: "글자 크게", shortcut: "Ctrl+=" },
      { id: "view.fontDown", label: "글자 작게", shortcut: "Ctrl+-" },
    ],
  },
  {
    label: "도구",
    items: [
      { id: "tools.settings", label: "설정…" },
      { id: "tools.openDir", label: "저장 위치 열기" },
      { id: "tools.trash", label: "휴지통" },
      { id: "tools.drafts", label: "저장하지 못한 입력…" },
      { id: "tools.restoreBackup", label: "백업에서 복원…" },
      "-",
      { id: "tools.search", label: "전체 검색", shortcut: "Ctrl+Shift+F" },
    ],
  },
  { label: "도움말", items: [{ id: "help.about", label: "노트 정보" }] },
];

export function matchesShortcut(e: Pick<KeyboardEvent, "key" | "ctrlKey" | "shiftKey" | "altKey">, shortcut: string): boolean {
  const parts = shortcut.split("+");
  const key = parts[parts.length - 1];
  const mods = new Set(parts.slice(0, -1));
  return e.ctrlKey === mods.has("Ctrl") && e.shiftKey === mods.has("Shift") && e.altKey === mods.has("Alt") && e.key.toLowerCase() === key.toLowerCase();
}
