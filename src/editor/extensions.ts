import { getSchema, type Extensions } from "@tiptap/core";
import type { Schema } from "@tiptap/pm/model";
import Highlight from "@tiptap/extension-highlight";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import TextAlign from "@tiptap/extension-text-align";
import TaskItem from "@tiptap/extension-task-item";
import TaskList from "@tiptap/extension-task-list";
import StarterKit from "@tiptap/starter-kit";

/** 링크는 웹 주소와 메일만 허용한다(javascript:, file:, data: 등 거부). */
const SAFE_LINK = /^(?:https?:\/\/|mailto:)/i;

/**
 * 링크로 걸어도 되는 주소인가. 접두사만이 아니라 주소 안의 공백·제어문자, 메일 머리글을 끼워 넣는 `%0D%0A`,
 * 호스트가 없는 주소(`https://`)도 거부한다. 링크 창과 편집기가 같은 규칙을 쓴다.
 */
export function isSafeLink(url: string): boolean {
  const v = url.trim();
  if (!SAFE_LINK.test(v) || /[\s\u0000-\u001f\u007f]/.test(v) || /%0[ad]/i.test(v)) return false;
  try {
    return new URL(v).href.length > 0;
  } catch {
    return false;
  }
}

/** 에디터 확장 구성. StarterKit v3에는 밑줄·링크가 이미 들어 있다. */
export function buildExtensions(): Extensions {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3] },
      link: {
        openOnClick: false, // 클릭해도 앱 안에서 이동하지 않는다
        autolink: false,
        isAllowedUri: (url, ctx) => isSafeLink(url) && ctx.defaultValidate(url),
      },
    }),
    Highlight,
    TextAlign.configure({ types: ["heading", "paragraph"] }),
    Table.configure({ resizable: false }),
    TableRow,
    TableHeader,
    TableCell,
    TaskList,
    TaskItem.configure({ nested: true }),
  ];
}

let schema: Schema | undefined;

/**
 * 편집기가 그대로 열 수 있는 문서인지 본다. 모르는 블록·표시가 있으면 TipTap이 조용히 버리고 빈 문서로 열어
 * 첫 입력에 원본을 덮어쓸 수 있으므로, 그런 문서는 열지 않는다. 열 수 없으면 이유를, 괜찮으면 null.
 * 본문(content)이 아예 없는 문서는 편집기가 빈 문단으로 채우므로 정상으로 본다.
 */
export function checkDoc(doc: unknown): string | null {
  const d = doc as { content?: unknown[] } | null;
  if (!d || !Array.isArray(d.content) || d.content.length === 0) return null;
  try {
    schema ??= getSchema(buildExtensions());
    schema.nodeFromJSON(doc).check();
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : "지원하지 않는 형식의 내용이 있습니다";
  }
}
