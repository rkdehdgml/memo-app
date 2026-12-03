import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FONT_CHOICES } from "./fontChoices";

// 가져오는 글꼴 CSS 파일이 실제로 있고, 선택지의 글꼴 이름이 CSS의 이름과 같은지 확인한다(없으면 빌드가 깨진다).
describe("번들 글꼴", () => {
  const src = readFileSync("src/fonts.ts", "utf8");
  const imports = [...src.matchAll(/import "(@fontsource\/[^"]+)"/g)].map((m) => m[1]);
  it("가져오는 CSS가 모두 존재한다", () => {
    for (const i of imports) expect(existsSync(`node_modules/${i}`), i).toBe(true);
  });
  it("모든 선택지가 글꼴 CSS를 가져오고 이름이 맞다", () => {
    for (const f of FONT_CHOICES) {
      const css = imports.find((i) => i.startsWith(`@fontsource/${f.id}/korean-`));
      expect(css, f.id).toBeTruthy();
      expect(readFileSync(`node_modules/${css}`, "utf8"), f.id).toContain(`font-family: '${f.family}'`);
    }
  });
});
