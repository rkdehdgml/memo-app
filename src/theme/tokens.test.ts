import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { THEMES, THEME_FONTS, applyTheme, resolveMode } from "./tokens";

const KEYS = ["paper", "side", "bar", "ink", "muted", "line", "accent", "hi", "head", "sel", "active"] as const;

function lum(hex: string) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

describe("resolveMode", () => {
  it("system은 OS 설정을 따르고 light·dark는 그대로다", () => {
    expect(resolveMode("system", true)).toBe("dark");
    expect(resolveMode("system", false)).toBe("light");
    expect(resolveMode("light", true)).toBe("light");
    expect(resolveMode("dark", false)).toBe("dark");
  });
});

describe("THEMES", () => {
  const combos = (["paper", "ruled", "grid", "plain"] as const).flatMap((t) => (["light", "dark"] as const).map((m) => [t, m] as const));

  it("3테마 × 2모드 모두 필요한 색 키를 가진다", () => {
    for (const [t, m] of combos) for (const k of KEYS) expect(THEMES[t][m][k], `${t}/${m}/${k}`).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it.each(combos)("%s/%s: 글자 대비가 4.5 이상이다", (t, m) => {
    const p = THEMES[t][m];
    expect(contrast(p.ink, p.paper), "본문").toBeGreaterThanOrEqual(4.5);
    expect(contrast(p.ink, p.sel), "선택 항목").toBeGreaterThanOrEqual(4.5);
    expect(contrast(p.muted, p.side), "사이드바 보조 글자").toBeGreaterThanOrEqual(4.5);
    expect(contrast(p.muted, p.bar), "상태줄").toBeGreaterThanOrEqual(4.5);
    expect(contrast(p.muted, p.paper), "보조 글자").toBeGreaterThanOrEqual(4.5);
    expect(contrast(p.accent, p.paper), "제목 강조색(큰 글자)").toBeGreaterThanOrEqual(3);
    expect(contrast(p.ink, p.hi), "형광펜 위 글자").toBeGreaterThanOrEqual(4.5);
  });

  it("글꼴 정의가 3테마에 있다", () => {
    for (const t of ["paper", "ruled", "grid"] as const) expect(THEME_FONTS[t].body).toBeTruthy();
  });
});

describe("applyTheme", () => {
  let listeners: Array<() => void>;
  let dark: boolean;
  beforeEach(() => {
    listeners = [];
    dark = false;
    vi.stubGlobal("matchMedia", () => ({
      get matches() { return dark; },
      addEventListener: (_: string, fn: () => void) => listeners.push(fn),
      removeEventListener: (_: string, fn: () => void) => { listeners = listeners.filter((l) => l !== fn); },
    }));
  });
  afterEach(() => { vi.unstubAllGlobals(); document.documentElement.removeAttribute("style"); });

  it("html에 테마·모드·색 변수·글자 크기를 넣는다", () => {
    applyTheme({ theme: "grid", mode: "dark", fontSize: 19 });
    const el = document.documentElement;
    expect([el.dataset.theme, el.dataset.mode]).toEqual(["grid", "dark"]);
    expect(el.style.getPropertyValue("--paper")).toBe(THEMES.grid.dark.paper);
    expect(el.style.getPropertyValue("--font-size")).toBe("19px");
  });

  it("글꼴을 고르면 본문·제목 글꼴이 바뀌고, 비우면 테마 기본으로 돌아간다", () => {
    applyTheme({ theme: "paper", mode: "light", fontSize: 17, fontFamily: "jua" });
    const el = document.documentElement;
    expect(el.style.getPropertyValue("--font-body")).toMatch(/^"Jua"/);
    expect(el.style.getPropertyValue("--font-heading")).toMatch(/^"Jua"/);
    applyTheme({ theme: "paper", mode: "light", fontSize: 17, fontFamily: "" });
    expect(el.style.getPropertyValue("--font-body")).toBe(THEME_FONTS.paper.body);
  });

  it("system 모드는 OS 변경을 따라가고, 해제하면 더 따라가지 않는다", () => {
    const off = applyTheme({ theme: "paper", mode: "system", fontSize: 17 });
    expect(document.documentElement.dataset.mode).toBe("light");
    dark = true;
    listeners.forEach((l) => l());
    expect(document.documentElement.dataset.mode).toBe("dark");
    off();
    expect(listeners).toHaveLength(0);
  });

  it("알 수 없는 값은 기본 테마·시스템 모드로 보정한다", () => {
    // @ts-expect-error 일부러 잘못된 값
    applyTheme({ theme: "neon", mode: "auto", fontSize: 99 });
    const el = document.documentElement;
    expect(el.dataset.theme).toBe("paper");
    expect(el.style.getPropertyValue("--font-size")).toBe("40px");
  });

  it("plain(에디트플러스) 테마는 줄·무늬가 없고 라이트는 흰 바탕·검정 글자, 다크는 검은 바탕이다", () => {
    for (const m of ["light", "dark"] as const) expect(THEMES.plain[m].pattern).toBe("none");
    expect(THEMES.plain.light.paper).toBe("#FFFFFF");
    expect(THEMES.plain.light.ink).toBe("#000000");
    expect(lum(THEMES.plain.dark.paper)).toBeLessThan(0.02);
    expect(lum(THEMES.plain.dark.ink)).toBeGreaterThan(0.5);
  });

  it("글자 크기에 따라 줄 간격(--lh)과 배율(--zoom)이 같은 비율로 바뀐다(기준 17px = 32px)", () => {
    const el = document.documentElement;
    for (const [size, zoom, lh] of [[17, 1, 32], [34, 2, 64], [10, 10 / 17, 320 / 17]] as const) {
      applyTheme({ theme: "paper", mode: "light", fontSize: size });
      expect(Number(el.style.getPropertyValue("--zoom")), String(size)).toBeCloseTo(zoom, 5);
      expect(parseFloat(el.style.getPropertyValue("--lh")), String(size)).toBeCloseTo(lh, 5);
    }
    applyTheme({ theme: "paper", mode: "light", fontSize: 5 }); // 범위 밖은 10으로
    expect(el.style.getPropertyValue("--font-size")).toBe("10px");
  });

  it("줄노트·모눈 무늬는 줄 간격 변수를 따라가 글자 크기에 맞춰 같이 커지고 작아진다", () => {
    expect(THEMES.ruled.light.pattern).toContain("var(--lh)");
    expect(THEMES.ruled.light.pattern).not.toMatch(/\b32px\b/);
    expect(THEMES.grid.light.patternSize).toBe("var(--lh) var(--lh)");
  });
});
