import { CodeRenderable, RGBA, TextAttributes, type MarkdownOptions, type TextChunk } from "@opentui/core";
import { C } from "./theme";

const BARE_URL = /https?:\/\/[^\s<>()[\]{}"'`]+/g;
const TRAILING_URL_PUNCTUATION = /[.,;:!?)]{1,}$/;
const LINK_COLOR = RGBA.fromHex(C.blue);

function linkedChunk(chunk: TextChunk, url: string, linkColor: RGBA): TextChunk {
  return {
    ...chunk,
    fg: linkColor,
    attributes: (chunk.attributes ?? TextAttributes.NONE) | TextAttributes.UNDERLINE,
    link: { url },
  };
}

/** Apply the reader's link treatment without disturbing Markdown's link metadata. */
export function styleLinkedChunks(chunks: TextChunk[], linkColor: RGBA): TextChunk[] {
  return styleLinkedChunksWithBlockedUrls(chunks, linkColor);
}

function styleLinkedChunksWithBlockedUrls(
  chunks: TextChunk[],
  linkColor: RGBA,
  blockedUrls: ReadonlySet<string> = new Set(),
): TextChunk[] {
  return chunks.flatMap((chunk) => {
    if (chunk.link) return [linkedChunk(chunk, chunk.link.url, linkColor)];

    const segments: TextChunk[] = [];
    let cursor = 0;
    for (const match of chunk.text.matchAll(BARE_URL)) {
      const start = match.index ?? 0;
      if (start > cursor) segments.push({ ...chunk, text: chunk.text.slice(cursor, start) });

      const raw = match[0];
      const trailing = raw.match(TRAILING_URL_PUNCTUATION)?.[0] ?? "";
      const url = trailing.length > 0 ? raw.slice(0, -trailing.length) : raw;
      if (url.length > 0) {
        segments.push(blockedUrls.has(url) ? { ...chunk, text: url } : linkedChunk({ ...chunk, text: url }, url, linkColor));
      }
      if (trailing.length > 0) segments.push({ ...chunk, text: trailing });
      cursor = start + raw.length;
    }
    if (cursor < chunk.text.length) segments.push({ ...chunk, text: chunk.text.slice(cursor) });
    return segments.length > 0 ? segments : [chunk];
  });
}

function inlineCodeUrls(markdown: string): Set<string> {
  const result = new Set<string>();
  // Code-span URLs are content, not navigation. Syntax colours are not a
  // reliable signal because they arrive asynchronously from tree-sitter.
  for (const match of markdown.matchAll(/(`+)([\s\S]*?)\1/g)) {
    for (const urlMatch of match[2]!.matchAll(BARE_URL)) {
      const raw = urlMatch[0]!;
      const trailing = raw.match(TRAILING_URL_PUNCTUATION)?.[0] ?? "";
      result.add(trailing.length > 0 ? raw.slice(0, -trailing.length) : raw);
    }
  }
  return result;
}

/** Adds terminal hyperlink metadata to Markdown links and bare HTTP(S) URLs. */
export const renderLinkedMarkdownNode: NonNullable<MarkdownOptions["renderNode"]> = (token, context) => {
  const renderable = context.defaultRender();
  if (renderable instanceof CodeRenderable) {
    renderable.wrapMode = "word";
    // Fenced code must remain copyable source, even when it contains a URL.
    // The default Markdown renderer installs a broad URL detector.
    if (token.type === "code") {
      renderable.onChunks = async (chunks) => chunks;
      return renderable;
    }
    const detectLinks = renderable.onChunks;
    const raw = typeof (token as { raw?: unknown }).raw === "string"
      ? (token as { raw: string }).raw
      : "";
    const blockedUrls = inlineCodeUrls(raw);
    renderable.onChunks = async (chunks, chunkContext) => {
      const linked = detectLinks ? await detectLinks(chunks, chunkContext) : chunks;
      return styleLinkedChunksWithBlockedUrls(linked ?? chunks, LINK_COLOR, blockedUrls);
    };
  }
  return renderable;
};
