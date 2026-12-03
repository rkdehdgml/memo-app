const FOCUSABLE = 'button:not([disabled]):not([tabindex="-1"]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex="0"]';

/** 모달 창의 keydown에서 부른다. Tab·Shift+Tab이 창 밖(배경)으로 나가지 않고 창 안에서 돌게 한다. */
export function trapTab(e: React.KeyboardEvent<HTMLElement>) {
  if (e.key !== "Tab") return;
  const box = e.currentTarget;
  const items = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)];
  const at = document.activeElement;
  const edge = e.shiftKey ? items[0] : items[items.length - 1];
  // 후보 안에서 가장자리가 아니면 기본 이동에 맡긴다. 후보 밖(비활성화된 버튼 등)이면 창 안으로 데려온다.
  if (at !== edge && items.includes(at as HTMLElement)) return;
  e.preventDefault();
  (e.shiftKey ? items[items.length - 1] : items[0])?.focus();
}
