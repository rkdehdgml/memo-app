/** 메모(TipTap JSON)를 마크다운 문자열로 바꾼다. 읽기만 하며 입력을 바꾸지 않는다. */
interface Mark { type?: string; attrs?: Record<string, unknown> }
interface Node { type?: string; text?: string; attrs?: Record<string, unknown>; marks?: Mark[]; content?: Node[] }

const kids = (n: Node) => (Array.isArray(n.content) ? n.content : []);
const LISTS = new Set(["bulletList", "orderedList", "taskList"]);

// shortcut: 합친 칸(colspan·rowspan)은 표현하지 못하고 칸마다 따로 적는다, 필요해지면 HTML 표로 내보내기.

/** 글자 속 마크다운 기호를 이스케이프한다. */
const esc = (s: string) => s.replace(/([\\*_`[\]<])/g, "\\$1");

/** 줄 맨 앞에 와서 제목·인용·목록·구분선으로 읽힐 글자를 이스케이프한다. */
function escLineStarts(s: string): string {
  return s
    .split("\n")
    .map((l) =>
      l
        .replace(/^( {0,3})(#{1,6})(\s)/, "$1\\$2$3")
        .replace(/^( {0,3})>/, "$1\\>")
        .replace(/^( {0,3})([-+])(\s)/, "$1\\$2$3")
        .replace(/^( {0,3})(\d+)\.(\s)/, "$1$2\\.$3")
        .replace(/^( {0,3})(-{3,}|={3,})\s*$/, "$1\\$2"),
    )
    .join("\n");
}

const longestRun = (s: string, ch: string) => (s.match(new RegExp(`${ch}+`, "g")) ?? []).reduce((max, m) => Math.max(max, m.length), 0);

function textNode(n: Node): string {
  const raw = n.text ?? "";
  const marks = (n.marks ?? []).map((m) => m.type);
  const [, lead, core, trail] = /^(\s*)([\s\S]*?)(\s*)$/.exec(raw) ?? ["", "", raw, ""];
  if (core === "") return raw;
  let s: string;
  if (marks.includes("code")) {
    const fence = "`".repeat(longestRun(core, "`") + 1);
    s = /^`|`$/.test(core) ? `${fence} ${core} ${fence}` : `${fence}${core}${fence}`;
  } else {
    s = esc(core);
  }
  // 안쪽부터 감싼다: 취소선 → 기울임 → 굵게 → 밑줄 → 형광펜 → 링크.
  if (marks.includes("strike")) s = `~~${s}~~`;
  if (marks.includes("italic")) s = `*${s}*`;
  if (marks.includes("bold")) s = `**${s}**`;
  if (marks.includes("underline")) s = `<u>${s}</u>`;
  if (marks.includes("highlight")) s = `<mark>${s}</mark>`;
  const link = (n.marks ?? []).find((m) => m.type === "link");
  const href = typeof link?.attrs?.href === "string" ? link.attrs.href : "";
  if (href) s = `[${s}](${href.replace(/ /g, "%20").replace(/\(/g, "%28").replace(/\)/g, "%29")})`;
  return lead + s + trail;
}

function inline(content: Node[] | undefined, inTable = false): string {
  const out = (content ?? [])
    .map((n) => (n.type === "text" ? textNode(n) : n.type === "hardBreak" ? (inTable ? "<br>" : "  \n") : inline(n.content, inTable)))
    .join("");
  return escLineStarts(out);
}

function blocks(nodes: Node[]): string[] {
  return nodes.map(block).filter((s) => s !== "");
}

function list(n: Node): string {
  const start = typeof n.attrs?.start === "number" ? n.attrs.start : 1;
  return kids(n)
    .map((item, i) => {
      const marker =
        n.type === "orderedList" ? `${start + i}. ` : n.type === "taskList" ? `- [${item.attrs?.checked ? "x" : " "}] ` : "- ";
      const indent = " ".repeat(n.type === "taskList" ? 2 : marker.length);
      const parts = kids(item).map((c) => ({ s: block(c), list: LISTS.has(c.type ?? "") })).filter((x) => x.s !== "");
      let body = parts[0]?.s ?? "";
      for (const x of parts.slice(1)) body += (x.list ? "\n" : "\n\n") + x.s;
      const lines = body.split("\n").map((l, k) => (k === 0 || l === "" ? l : indent + l));
      return marker + lines.join("\n");
    })
    .join("\n");
}

function table(n: Node): string {
  const rows = kids(n).map((r) =>
    kids(r).map((cell) =>
      kids(cell)
        .map((b) => (b.type === "paragraph" ? inline(b.content, true) : block(b).replace(/\n+/g, "<br>")))
        .filter((s) => s !== "")
        .join("<br>")
        .replace(/\|/g, "\\|"),
    ),
  );
  if (rows.length === 0) return "";
  const width = Math.max(1, ...rows.map((r) => r.length));
  const line = (r: string[]) => `| ${Array.from({ length: width }, (_, i) => r[i] ?? "").join(" | ")} |`;
  return [line(rows[0]), `| ${Array(width).fill("---").join(" | ")} |`, ...rows.slice(1).map(line)].join("\n");
}

function block(n: Node): string {
  switch (n.type) {
    case "paragraph":
      return inline(n.content);
    case "heading": {
      const level = typeof n.attrs?.level === "number" ? Math.min(6, Math.max(1, n.attrs.level)) : 1;
      return `${"#".repeat(level)} ${inline(n.content)}`;
    }
    case "bulletList":
    case "orderedList":
    case "taskList":
      return list(n);
    case "blockquote":
      return blocks(kids(n))
        .join("\n\n")
        .split("\n")
        .map((l) => (l === "" ? ">" : `> ${l}`))
        .join("\n");
    case "codeBlock": {
      const code = kids(n).map((c) => c.text ?? "").join("");
      const fence = "`".repeat(Math.max(3, longestRun(code, "`") + 1));
      const lang = typeof n.attrs?.language === "string" && /^[\w+#.-]*$/.test(n.attrs.language) ? n.attrs.language : "";
      return `${fence}${lang}\n${code}\n${fence}`;
    }
    case "horizontalRule":
      return "---";
    case "table":
      return table(n);
    default:
      // 모르는 블록은 버리지 않고 안의 글자를 살린다.
      return blocks(kids(n)).join("\n\n");
  }
}

export function docToMarkdown(doc: unknown): string {
  const d = doc as Node | null;
  if (!d || typeof d !== "object") return "";
  const text = blocks(kids(d)).join("\n\n");
  return text === "" ? "" : `${text}\n`;
}
