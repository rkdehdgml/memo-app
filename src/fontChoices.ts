/** 앱에 포함한 무료 한글 글꼴(OFL). id는 설정에 저장되고, 화면에서만 글꼴 이름으로 바뀐다(설정 값이 CSS에 직접 들어가지 않는다). */
export const SYSTEM_FONT = "system";

export const FONT_CHOICES: { id: string; label: string; family: string }[] = [
  { id: "gowun-batang", label: "고운바탕", family: "Gowun Batang" },
  { id: "gowun-dodum", label: "고운돋움", family: "Gowun Dodum" },
  { id: "nanum-pen-script", label: "나눔손글씨 펜", family: "Nanum Pen Script" },
  { id: "noto-sans-kr", label: "노토 산스", family: "Noto Sans KR" },
  { id: "noto-serif-kr", label: "노토 세리프", family: "Noto Serif KR" },
  { id: "nanum-gothic", label: "나눔고딕", family: "Nanum Gothic" },
  { id: "nanum-myeongjo", label: "나눔명조", family: "Nanum Myeongjo" },
  { id: "nanum-gothic-coding", label: "나눔고딕코딩", family: "Nanum Gothic Coding" },
  { id: "ibm-plex-sans-kr", label: "IBM 플렉스 산스", family: "IBM Plex Sans KR" },
  { id: "black-han-sans", label: "블랙한산스", family: "Black Han Sans" },
  { id: "do-hyeon", label: "도현", family: "Do Hyeon" },
  { id: "jua", label: "주아", family: "Jua" },
  { id: "song-myung", label: "송명", family: "Song Myung" },
  { id: "sunflower", label: "해바라기", family: "Sunflower" },
  { id: "gamja-flower", label: "감자꽃", family: "Gamja Flower" },
  { id: "gaegu", label: "개구", family: "Gaegu" },
  { id: "hi-melody", label: "하이멜로디", family: "Hi Melody" },
  { id: "single-day", label: "싱글데이", family: "Single Day" },
  { id: "poor-story", label: "푸어스토리", family: "Poor Story" },
  { id: "east-sea-dokdo", label: "동해독도", family: "East Sea Dokdo" },
];

const SYSTEM_STACK = '"Malgun Gothic", "Segoe UI", system-ui, sans-serif';

/** 설정 값 → CSS font-family. 비었거나 모르는 값이면 null(테마 기본 글꼴). */
export function fontStack(id: string | undefined): string | null {
  if (id === SYSTEM_FONT) return SYSTEM_STACK;
  const f = FONT_CHOICES.find((c) => c.id === id);
  return f ? `"${f.family}", ${SYSTEM_STACK}` : null;
}
