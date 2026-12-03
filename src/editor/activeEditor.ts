import type { Editor } from "@tiptap/core";

let active: Editor | null = null;

/** 지금 화면에 열려 있는 편집기(메뉴·단축키가 서식 명령을 보낼 때 쓴다). */
export const getActiveEditor = () => active;

/** 등록한 편집기가 이미 다른 것으로 바뀌었으면 해제하지 않는다. */
export function setActiveEditor(editor: Editor | null, expectedCurrent?: Editor) {
  if (editor === null && expectedCurrent && active !== expectedCurrent) return;
  active = editor;
}
