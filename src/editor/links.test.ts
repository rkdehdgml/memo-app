import { describe, expect, it } from "vitest";
import { isSafeLink } from "./extensions";

describe("isSafeLink", () => {
  it("웹 주소와 메일만 허용하고 앞뒤 공백은 무시한다", () => {
    for (const ok of ["https://example.com", "http://a.kr/x?y=1#z", "mailto:a@b.kr", "  https://a.kr  ", "HTTPS://A.KR"]) expect(isSafeLink(ok), ok).toBe(true);
  });

  it("다른 스킴·대소문자만 바꾼 javascript:·file:·data:는 거부한다", () => {
    for (const bad of ["javascript:alert(1)", "JAVASCRIPT:alert(1)", "file:///C:/x", "data:text/html,x", "vbscript:x", "ftp://a.kr", "//a.kr", "a.kr"]) expect(isSafeLink(bad), bad).toBe(false);
  });

  it("주소 안의 공백·제어문자·줄바꿈 인코딩, 호스트가 없는 주소는 거부한다", () => {
    const bad = ["https://", "https://exa mple.com", "https://a.kr/\u0000x", "https://a.kr/\nx", "https://a.kr/\tx", "mailto:a@b.kr?subject=x%0D%0ABcc:y@z.kr", "mailto:a@b.kr?x=%0a"];
    for (const b of bad) expect(isSafeLink(b), JSON.stringify(b)).toBe(false);
  });
});
