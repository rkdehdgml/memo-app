import type { Editor } from "@tiptap/core";

export interface SlashItem {
  id: string;
  title: string;
  /** 시안의 왼쪽 기호 */
  icon: string;
  keywords: string[];
  run: (editor: Editor) => void;
}

const heading = (level: 1 | 2 | 3) => (e: Editor) => void e.chain().focus().setNode("heading", { level }).run();

export const SLASH_ITEMS: SlashItem[] = [
  { id: "h1", title: "제목 1", icon: "H1", keywords: ["h1", "heading", "제목"], run: heading(1) },
  { id: "h2", title: "제목 2", icon: "H2", keywords: ["h2", "heading", "제목"], run: heading(2) },
  { id: "h3", title: "제목 3", icon: "H3", keywords: ["h3", "heading", "제목"], run: heading(3) },
  { id: "bullet", title: "글머리 목록", icon: "•", keywords: ["bullet", "list", "목록", "글머리"], run: (e) => void e.chain().focus().toggleBulletList().run() },
  { id: "ordered", title: "번호 목록", icon: "1.", keywords: ["number", "ordered", "목록", "번호"], run: (e) => void e.chain().focus().toggleOrderedList().run() },
  { id: "todo", title: "체크 목록", icon: "☐", keywords: ["todo", "task", "check", "체크", "할일"], run: (e) => void e.chain().focus().toggleTaskList().run() },
  { id: "table", title: "표", icon: "▦", keywords: ["table", "표"], run: (e) => void e.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
  { id: "quote", title: "인용", icon: "”", keywords: ["quote", "인용"], run: (e) => void e.chain().focus().toggleBlockquote().run() },
  { id: "code", title: "코드 블록", icon: "</>", keywords: ["code", "코드"], run: (e) => void e.chain().focus().toggleCodeBlock().run() },
  { id: "divider", title: "구분선", icon: "―", keywords: ["divider", "hr", "line", "구분선"], run: (e) => void e.chain().focus().setHorizontalRule().run() },
];

/** 입력한 글자가 제목·키워드 앞부분과 맞는 항목만 남긴다. 빈 검색어는 전부. */
export function filterSlashItems(query: string): SlashItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return SLASH_ITEMS;
  return SLASH_ITEMS.filter((i) => [i.title, ...i.keywords].some((k) => k.toLowerCase().startsWith(q)));
}
