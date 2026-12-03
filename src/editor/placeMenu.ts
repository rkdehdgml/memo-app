const MARGIN = 8;
const GAP = 4;

/**
 * 커서 옆에 띄우는 메뉴의 위치. 오른쪽 끝·화면 아래에서도 잘리지 않게 보정한다.
 * 아래·위 어느 쪽에도 다 안 들어가면 더 넓은 쪽에 두고 maxHeight로 줄인다(커서를 덮지 않는다).
 */
export function placeMenu(caret: { left: number; top: number; bottom: number }, width: number, height: number, view: { width: number; height: number }) {
  const left = Math.max(MARGIN, Math.min(caret.left, view.width - width - MARGIN));
  const below = Math.max(0, view.height - caret.bottom - GAP - MARGIN);
  const above = Math.max(0, caret.top - GAP - MARGIN);
  if (height <= below) return { left, top: caret.bottom + GAP, maxHeight: height };
  if (height <= above) return { left, top: caret.top - GAP - height, maxHeight: height };
  return below >= above
    ? { left, top: caret.bottom + GAP, maxHeight: below }
    : { left, top: caret.top - GAP - above, maxHeight: above };
}
