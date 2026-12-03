import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");
const conf = JSON.parse(read("src-tauri/tauri.conf.json"));

/** CSP를 지시문별로 쪼갠다: { "img-src": ["'self'", "data:"], ... } */
function parseCsp(csp: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const part of csp.split(";")) {
    const [name, ...sources] = part.trim().split(/\s+/);
    if (name) out[name] = sources;
  }
  return out;
}

const LOCAL_SOURCES = new Set(["'self'", "data:", "'unsafe-inline'", "'none'"]);

describe("로컬 전용 보안 기본값", () => {
  it("CSP의 모든 지시문은 로컬 출처만 허용한다", () => {
    const csp = parseCsp(conf.app.security.csp);
    expect(csp["default-src"]).toEqual(["'self'"]);
    expect(csp["connect-src"]).toBeUndefined();
    for (const [name, sources] of Object.entries(csp)) {
      expect(sources.filter((s) => !LOCAL_SOURCES.has(s)), `${name} 에 외부 출처`).toEqual([]);
    }
  });

  it("지시문별 파서가 외부 출처를 잡아낸다", () => {
    const bad = parseCsp("default-src 'self'; img-src 'self' example.invalid");
    expect(bad["img-src"].filter((s) => !LOCAL_SOURCES.has(s))).toEqual(["example.invalid"]);
  });

  it("네트워크·외부 열기 계열 의존성이 없다", () => {
    const banned = /(http|updater|reqwest|axios|opener|shell|fetch)/i;
    const pkg = JSON.parse(read("package.json"));
    const js = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
    expect(js.filter((n: string) => banned.test(n))).toEqual([]);
    const cargo = read("src-tauri/Cargo.toml").split("[dependencies]")[1] ?? "";
    const rust = cargo.split("[profile")[0].match(/^[a-z0-9_-]+(?=\s*=)/gim) ?? [];
    expect(rust.filter((n: string) => banned.test(n))).toEqual([]);
  });

  it("모든 capability 파일에 http·shell·fs·opener 권한이 없다", () => {
    const dir = resolve(process.cwd(), "src-tauri/capabilities");
    const files = readdirSync(dir).filter((f) => f.endsWith(".json"));
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      expect(read(`src-tauri/capabilities/${f}`), f).not.toMatch(/(http|shell|fs:|opener)/i);
    }
  });

  it("창 이동은 앱 안에서만 허용한다(on_navigation)", () => {
    const lib = read("src-tauri/src/lib.rs");
    expect(lib).toContain("on_navigation");
    expect(conf.app.windows[0].create).toBe(false);
  });
});
