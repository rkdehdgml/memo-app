import type { ModeName, ThemeName } from "../api";
import { fontStack } from "../fontChoices";

export interface Palette {
  paper: string; side: string; bar: string; ink: string; muted: string; line: string;
  accent: string; hi: string; head: string; sel: string; active: string;
  /** 본문 배경 무늬(줄·격자). 없으면 none */
  pattern: string; patternSize: string; patternPos: string;
}
type Mode = "light" | "dark";

const RULED = (c: string) => `repeating-linear-gradient(to bottom, transparent 0, transparent calc(var(--lh) - 1px), ${c} calc(var(--lh) - 1px), ${c} var(--lh))`;
const GRID = (c: string) => `linear-gradient(${c} 1px, transparent 1px), linear-gradient(90deg, ${c} 1px, transparent 1px)`;

// 색값은 docs/mockups/Main.dc.html 의 TH 표에서 그대로 옮겼다.
export const THEMES: Record<ThemeName, Record<Mode, Palette>> = {
  paper: {
    light: { paper: "#FBF6EA", side: "#F1E8D3", bar: "#E8DDC3", ink: "#3B2F25", muted: "#6E5F50", line: "#D9CBB0", accent: "#A4442B", hi: "#F6E3A8", head: "#EFE4C9", sel: "#E6D9BA", active: "#FBF6EA", pattern: "none", patternSize: "auto", patternPos: "0 0" },
    dark: { paper: "#26211C", side: "#1B1814", bar: "#15120F", ink: "#EADFCB", muted: "#B6A68F", line: "#3D352C", accent: "#E3A857", hi: "#5B4A1E", head: "#322B24", sel: "#352E26", active: "#26211C", pattern: "none", patternSize: "auto", patternPos: "0 0" },
  },
  ruled: {
    light: { paper: "#FFFEF8", side: "#DCE7D6", bar: "#C9D9C2", ink: "#23303B", muted: "#4F5E69", line: "#B4C9D2", accent: "#2F6B5E", hi: "#FFE98A", head: "#E6EFE0", sel: "#C2D5BA", active: "#FFFEF8", pattern: RULED("#CFE0E6"), patternSize: "auto", patternPos: "0 calc(var(--lh) - 3px * var(--zoom))" },
    dark: { paper: "#1F2A33", side: "#17222A", bar: "#111A20", ink: "#E3ECEF", muted: "#A9BAC2", line: "#34454F", accent: "#7FD1B9", hi: "#5A5420", head: "#2A3943", sel: "#2B3B46", active: "#1F2A33", pattern: RULED("#2E3F4A"), patternSize: "auto", patternPos: "0 calc(var(--lh) - 3px * var(--zoom))" },
  },
  grid: {
    light: { paper: "#F7FAFC", side: "#E6EDF3", bar: "#D5E0EA", ink: "#1E2A38", muted: "#51606F", line: "#BDCCDA", accent: "#1F5FA8", hi: "#CFE6FF", head: "#E3ECF4", sel: "#C9D9E8", active: "#F7FAFC", pattern: GRID("#DCE6EF"), patternSize: "var(--lh) var(--lh)", patternPos: "0 calc(var(--lh) / 2)" },
    dark: { paper: "#1B2430", side: "#141B25", bar: "#0F151D", ink: "#E6EDF5", muted: "#A3B2C2", line: "#2F3B4A", accent: "#6FB1FF", hi: "#2A4A70", head: "#263140", sel: "#273446", active: "#1B2430", pattern: GRID("#263241"), patternSize: "var(--lh) var(--lh)", patternPos: "0 calc(var(--lh) / 2)" },
  },
  // 에디트플러스처럼 줄·무늬 없는 흰 바탕/검은 바탕(흑백 계열)
  plain: {
    light: { paper: "#FFFFFF", side: "#F3F3F3", bar: "#E6E6E6", ink: "#000000", muted: "#555555", line: "#CCCCCC", accent: "#333333", hi: "#FFE97A", head: "#F0F0F0", sel: "#DADADA", active: "#FFFFFF", pattern: "none", patternSize: "auto", patternPos: "0 0" },
    dark: { paper: "#121212", side: "#0A0A0A", bar: "#000000", ink: "#E8E8E8", muted: "#A0A0A0", line: "#333333", accent: "#E0E0E0", hi: "#5C5C5C", head: "#1E1E1E", sel: "#2A2A2A", active: "#121212", pattern: "none", patternSize: "auto", patternPos: "0 0" },
  },
};

export const THEME_FONTS: Record<ThemeName, { heading: string; body: string; h1: string; h2: string }> = {
  paper: { heading: "'Gowun Batang', serif", body: "'Gowun Batang', serif", h1: "40px", h2: "26px" },
  ruled: { heading: "'Nanum Pen Script', 'Gowun Batang', cursive", body: "'Gowun Batang', serif", h1: "58px", h2: "42px" },
  grid: { heading: "'Gowun Dodum', sans-serif", body: "'Gowun Dodum', sans-serif", h1: "36px", h2: "24px" },
  plain: { heading: "'Malgun Gothic', 'Segoe UI', sans-serif", body: "'Malgun Gothic', 'Segoe UI', sans-serif", h1: "30px", h2: "22px" },
};

export function resolveMode(mode: ModeName, prefersDark: boolean): Mode {
  return mode === "system" ? (prefersDark ? "dark" : "light") : mode;
}

const MIN_FONT = 10, MAX_FONT = 40;
/** 기준 글자 크기(17px)에서 줄 간격 32px·제목·표 등 편집 영역 전체를 같은 비율로 키우고 줄인다. */
const BASE_SIZE = 17, BASE_LINE = 32;

/** html에 테마를 적용한다. system 모드면 OS 변경을 따라가며, 반환 함수로 구독을 해제한다. */
export function applyTheme(s: { theme: ThemeName; mode: ModeName; fontSize: number; fontFamily?: string }): () => void {
  const theme: ThemeName = s.theme in THEMES ? s.theme : "paper";
  const mode: ModeName = s.mode === "light" || s.mode === "dark" ? s.mode : "system";
  const size = Math.min(MAX_FONT, Math.max(MIN_FONT, Math.round(Number(s.fontSize)) || 17));
  const el = document.documentElement;
  const mq = typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)") : null;

  const paint = () => {
    const resolved = resolveMode(mode, mq?.matches ?? false);
    const p = THEMES[theme][resolved];
    const f = THEME_FONTS[theme];
    el.dataset.theme = theme;
    el.dataset.mode = resolved;
    for (const [k, v] of Object.entries({ ...p, "font-heading": f.heading, "font-body": f.body, h1: f.h1, h2: f.h2 })) {
      el.style.setProperty(`--${k.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`, v);
    }
    el.style.setProperty("--font-size", `${size}px`);
    el.style.setProperty("--zoom", String(size / BASE_SIZE));
    el.style.setProperty("--lh", `${(BASE_LINE * size) / BASE_SIZE}px`);
    const custom = fontStack(s.fontFamily); // 사용자가 고른 글꼴이 테마 기본보다 앞선다
    if (custom) {
      el.style.setProperty("--font-body", custom);
      el.style.setProperty("--font-heading", custom);
    }
  };
  paint();
  if (mode !== "system" || !mq) return () => {};
  mq.addEventListener("change", paint);
  return () => mq.removeEventListener("change", paint);
}
