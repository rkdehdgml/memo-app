import type { TreeNode } from "./api";

export interface Row { node: TreeNode; depth: number }

/** 펼친 폴더의 자식만 포함해 화면 순서대로 한 줄 목록으로 편다. */
export function flattenTree(nodes: TreeNode[], expanded: Set<string>, depth = 0): Row[] {
  return nodes.flatMap((node) => [
    { node, depth },
    ...(node.kind === "folder" && expanded.has(node.path) ? flattenTree(node.children, expanded, depth + 1) : []),
  ]);
}

/** `a/b/c.note.json` → `a/b`, 최상위는 빈 문자열. */
export function parentOf(path: string): string {
  const i = path.lastIndexOf("/");
  return i < 0 ? "" : path.slice(0, i);
}

/** `a/b/c.note.json` → `c` (확장자를 뗀 마지막 성분). */
export function titleOf(path: string): string {
  const name = path.slice(path.lastIndexOf("/") + 1);
  return name.endsWith(".note.json") ? name.slice(0, -".note.json".length) : name;
}

/** `a/b/c` → [`a`, `a/b`, `a/b/c`]. 빈 문자열은 빈 배열. */
export function pathChain(path: string): string[] {
  const parts = path ? path.split("/") : [];
  return parts.map((_, i) => parts.slice(0, i + 1).join("/"));
}
