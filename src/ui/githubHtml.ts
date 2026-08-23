/**
 * GitHub accepts Markdown with embedded HTML. OpenTUI's Markdown renderer
 * displays HTML tokens literally, so normalize the small HTML subset commonly
 * emitted by GitHub before handing the body to <markdown>.
 *
 * This is intentionally a tolerant text normalizer, rather than an HTML
 * parser. GitHub bodies can contain incomplete snippets and Markdown mixed
 * into the HTML text. Fenced and inline Markdown code are masked first so
 * source examples remain byte-for-byte unchanged.
 */

type MaskedValue = { marker: string; value: string };

const FENCE = /(^|\n)([ \t]{0,3})(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:\n\2\3[ \t]*(?:\n|$)|$)/g;
const INLINE_CODE = /(`+)([\s\S]*?)\1/g;
const TAG_NAME = /^[A-Za-z][A-Za-z0-9-]*$/;
const BLOCK_TAGS = new Set([
  "address", "article", "aside", "center", "dd", "details", "dialog", "div", "dl", "dt",
  "fieldset", "figcaption", "figure", "footer", "form", "header", "main", "nav", "p", "section",
]);
const HEADING_TAGS = new Set(["h1", "h2", "h3", "h4", "h5", "h6"]);
const INLINE_MARKUP: Record<string, string> = {
  b: "**",
  strong: "**",
  i: "*",
  em: "*",
  del: "~~",
  s: "~~",
  strike: "~~",
  code: "`",
  kbd: "`",
};
const UNSAFE_TAGS = /<(script|style|iframe|object|embed|canvas|textarea)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
const UNSAFE_VOID_TAGS = /<\/?(?:script|style|iframe|object|embed|canvas|textarea)\b[^>]*>/gi;

function mask(source: string, expression: RegExp, values: MaskedValue[], prefix: string): string {
  return source.replace(expression, (value) => {
    const marker = `\uE000${prefix}${values.length}\uE001`;
    values.push({ marker, value });
    return marker;
  });
}

function protectCode(source: string): { source: string; values: MaskedValue[] } {
  const values: MaskedValue[] = [];
  // Fences must be protected first; otherwise their inline code delimiters
  // could mask only a portion of the source block.
  let masked = mask(source, FENCE, values, "FENCE");
  masked = mask(masked, INLINE_CODE, values, "CODE");
  return { source: masked, values };
}

function restoreCode(source: string, values: MaskedValue[]): string {
  let restored = source;
  for (const { marker, value } of values) restored = restored.replaceAll(marker, value);
  return restored;
}

function decodeAttribute(value: string): string {
  return value
    .replaceAll("&amp;", "&")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">");
}

function decodeTextEntities(value: string): string {
  return value
    .replace(/&(amp|quot|apos|lt|gt|#39);/gi, (_match, entity: string) => {
      switch (entity.toLowerCase()) {
        case "amp": return "&";
        case "quot": return '"';
        case "apos":
        case "#39": return "'";
        case "lt": return "<";
        case "gt": return ">";
        default: return _match;
      }
    })
    .replace(/&#(x[0-9a-f]+|[0-9]+);/gi, (_match, value: string) => {
      const codePoint = value.toLowerCase().startsWith("x")
        ? Number.parseInt(value.slice(1), 16)
        : Number.parseInt(value, 10);
      return Number.isSafeInteger(codePoint) && codePoint >= 0 && codePoint <= 0x10FFFF
        ? String.fromCodePoint(codePoint)
        : _match;
    });
}

function attributes(raw: string): Map<string, string> {
  const result = new Map<string, string>();
  // Skip the opening '<tag' and closing '>'. GitHub attributes are simple
  // quoted or unquoted values; this deliberately ignores malformed pieces.
  const body = raw.replace(/^<\/?[A-Za-z][A-Za-z0-9-]*/, "").replace(/\/?>\s*$/, "");
  const pattern = /([A-Za-z_:][A-Za-z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  for (const match of body.matchAll(pattern)) {
    result.set(match[1]!.toLowerCase(), decodeAttribute(match[2] ?? match[3] ?? match[4] ?? ""));
  }
  return result;
}

function safeUrl(value: string | undefined): string | null {
  if (!value) return null;
  const url = value.trim();
  // Relative GitHub links and normal web/mail links are useful in the TUI;
  // reject executable schemes before they become terminal hyperlink metadata.
  if (/^(?:https?:|mailto:|\/|\.\.?\/|#)/i.test(url)) return url;
  return null;
}

function matchingTag(source: string, start: number): { end: number; raw: string } | null {
  const opening = source.slice(start).match(/^<\/?([A-Za-z][A-Za-z0-9-]*)/);
  if (!opening || !TAG_NAME.test(opening[1]!)) return null;
  const afterName = start + opening[0].length;
  const separator = source[afterName];
  if (separator !== ">" && separator !== "/" && !/\s/.test(separator ?? "")) return null;

  let quote: string | null = null;
  for (let index = afterName; index < source.length; index += 1) {
    const character = source[index]!;
    if (quote !== null) {
      if (character === quote) quote = null;
    } else if (character === "\"" || character === "'") {
      quote = character;
    } else if (character === ">") {
      return { end: index + 1, raw: source.slice(start, index + 1) };
    }
  }
  return null;
}

function isClosing(raw: string): boolean {
  return /^<\//.test(raw);
}

function tagName(raw: string): string {
  return raw.match(/^<\/?([A-Za-z][A-Za-z0-9-]*)/)?.[1]!.toLowerCase() ?? "";
}

type OpenTag = { name: string; href?: string; listKind?: "ul" | "ol"; listIndex?: number };

function openTag(raw: string, stack: OpenTag[]): string {
  const name = tagName(raw);
  const attrs = attributes(raw);
  if (name === "a") {
    const href = safeUrl(attrs.get("href"));
    stack.push({ name, href: href ?? undefined });
    return href ? "[" : "";
  }
  if (name === "img") {
    const src = safeUrl(attrs.get("src"));
    const alt = attrs.get("alt") ?? "image";
    return src ? `![${alt}](${src})` : alt;
  }
  if (name === "br") return "\n";
  if (name === "hr") return "\n\n---\n\n";
  if (name === "input" && attrs.get("type")?.toLowerCase() === "checkbox") {
    return attrs.get("checked") !== undefined ? "[x] " : "[ ] ";
  }
  if (name === "pre") {
    stack.push({ name });
    return "\n\n```\n";
  }
  if (name === "code" && !stack.some((item) => item.name === "pre")) {
    stack.push({ name });
    return "`";
  }
  if (INLINE_MARKUP[name] && !stack.some((item) => item.name === "pre")) {
    stack.push({ name });
    return INLINE_MARKUP[name]!;
  }
  if (name === "summary") return "\n\n### ";
  if (HEADING_TAGS.has(name)) return `\n\n${"#".repeat(Number(name[1]))} `;
  if (name === "p" && stack.some((item) => item.name === "li")) return "";
  if (name === "ul" || name === "ol") {
    stack.push({ name, listKind: name });
    return "\n\n";
  }
  if (name === "li") {
    const list = [...stack].reverse().find((item) => item.listKind);
    if (list?.listKind === "ol") {
      list.listIndex = (list.listIndex ?? 0) + 1;
      stack.push({ name });
      return `\n${list.listIndex}. `;
    }
    stack.push({ name });
    return "\n- ";
  }
  // Keeping a bare `>` while stripping nested HTML block boundaries produces
  // an orphan quote marker. The quoted content remains readable; Markdown
  // headings/lists inside it retain their own structure.
  if (name === "blockquote") return "\n\n";
  if (name === "table" || name === "thead" || name === "tbody" || name === "tfoot") return "\n\n";
  if (name === "tr") return "\n";
  if (name === "td" || name === "th") return "| ";
  if (BLOCK_TAGS.has(name)) return "\n\n";
  return "";
}

function closeTag(raw: string, stack: OpenTag[]): string {
  const name = tagName(raw);
  const index = [...stack].reverse().findIndex((item) => item.name === name);
  const open = index < 0 ? undefined : stack[stack.length - index - 1];
  if (index >= 0) stack.splice(stack.length - index - 1, index + 1);
  if (name === "a") return open?.href ? "](" + open.href + ")" : "";
  if (name === "pre") return "\n```\n";
  if (name === "code" && !stack.some((item) => item.name === "pre")) return "`";
  if (INLINE_MARKUP[name] && !stack.some((item) => item.name === "pre")) return INLINE_MARKUP[name]!;
  if (name === "summary" || HEADING_TAGS.has(name) || name === "li" || name === "tr") return "\n";
  if (name === "td" || name === "th") return " | ";
  if (name === "p" && stack.some((item) => item.name === "li")) return "";
  if (name === "blockquote" || name === "table" || name === "thead" || name === "tbody" || name === "tfoot" || BLOCK_TAGS.has(name)) return "\n\n";
  return "";
}

function normalizeHtml(source: string): string {
  const stack: OpenTag[] = [];
  let result = "";
  let cursor = 0;
  while (cursor < source.length) {
    const start = source.indexOf("<", cursor);
    if (start < 0) {
      result += source.slice(cursor);
      break;
    }
    result += source.slice(cursor, start);
    if (source.startsWith("<!--", start)) {
      const commentEnd = source.indexOf("-->", start + 4);
      cursor = commentEnd < 0 ? source.length : commentEnd + 3;
      continue;
    }
    const tag = matchingTag(source, start);
    if (!tag) {
      result += "<";
      cursor = start + 1;
      continue;
    }
    if (isClosing(tag.raw)) result += closeTag(tag.raw, stack);
    else {
      result += openTag(tag.raw, stack);
    }
    cursor = tag.end;
  }
  return result;
}

/** Convert GitHub's common embedded HTML subset into Markdown. */
export function githubHtmlToMarkdown(source: string | null | undefined): string {
  if (!source) return "";
  const protectedSource = protectCode(source);
  const withoutUnsafe = protectedSource.source
    .replace(UNSAFE_TAGS, "")
    .replace(UNSAFE_VOID_TAGS, "");
  const normalized = normalizeHtml(withoutUnsafe)
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/(^|\n)((?:[-*+] |\d+\. )[^\n]*)\n{2}(?=(?:[-*+] |\d+\. ))/g, "$1$2\n")
    .trim();
  // Decode entities introduced by HTML while code placeholders are still
  // masked, so existing Markdown code remains byte-for-byte unchanged.
  return restoreCode(decodeTextEntities(normalized), protectedSource.values);
}
