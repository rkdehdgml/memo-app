import { describe, expect, it } from "vitest";
import type { TreeNode } from "./api";
import { flattenTree, parentOf, pathChain, titleOf } from "./tree";

const note = (path: string, name: string): TreeNode => ({ name, path, kind: "note", children: [] });
const folder = (path: string, name: string, children: TreeNode[]): TreeNode => ({ name, path, kind: "folder", children });

const TREE: TreeNode[] = [
  folder("개인", "개인", [folder("개인/계획", "계획", [note("개인/계획/a.note.json", "a")]), note("개인/b.note.json", "b")]),
  note("빠른 메모.note.json", "빠른 메모"),
];

describe("flattenTree", () => {
  it("아무것도 펼치지 않으면 최상위만 깊이 0으로 나온다", () => {
    expect(flattenTree(TREE, new Set()).map((r) => [r.node.name, r.depth])).toEqual([["개인", 0], ["빠른 메모", 0]]);
  });

  it("펼친 폴더의 자식만 깊이를 올려 바로 아래에 나온다", () => {
    const rows = flattenTree(TREE, new Set(["개인"]));
    expect(rows.map((r) => [r.node.name, r.depth])).toEqual([["개인", 0], ["계획", 1], ["b", 1], ["빠른 메모", 0]]);
  });

  it("안쪽 폴더까지 펼치면 더 깊이 들어간다", () => {
    const rows = flattenTree(TREE, new Set(["개인", "개인/계획"]));
    expect(rows.map((r) => r.depth)).toEqual([0, 1, 2, 1, 0]);
  });

  it("바깥 폴더가 접혀 있으면 안쪽이 펼쳐져 있어도 숨는다", () => {
    expect(flattenTree(TREE, new Set(["개인/계획"])).map((r) => r.node.name)).toEqual(["개인", "빠른 메모"]);
  });
});

describe("parentOf", () => {
  it("상위 폴더 경로를 돌려주고 최상위는 빈 문자열", () => {
    expect(parentOf("개인/계획/a.note.json")).toBe("개인/계획");
    expect(parentOf("빠른 메모.note.json")).toBe("");
  });
});

describe("titleOf", () => {
  it("마지막 성분에서 확장자를 뗀다", () => {
    expect(titleOf("개인/계획/2026 상반기.note.json")).toBe("2026 상반기");
    expect(titleOf("폴더")).toBe("폴더");
  });
});

describe("pathChain", () => {
  it("경로를 위에서부터 한 단계씩 나눈다", () => {
    expect(pathChain("a/b/c")).toEqual(["a", "a/b", "a/b/c"]);
    expect(pathChain("")).toEqual([]);
  });
});
