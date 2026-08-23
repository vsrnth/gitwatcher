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
      if (url.length > 0) segments.push(linkedChunk({ ...chunk, text: url }, url, linkColor));
      if (trailing.length > 0) segments.push({ ...chunk, text: trailing });
      cursor = start + raw.length;
    }
    if (cursor < chunk.text.length) segments.push({ ...chunk, text: chunk.text.slice(cursor) });
    return segments.length > 0 ? segments : [chunk];
  });
}

/** Adds terminal hyperlink metadata to Markdown links and bare HTTP(S) URLs. */
export const renderLinkedMarkdownNode: NonNullable<MarkdownOptions["renderNode"]> = (_token, context) => {
  const renderable = context.defaultRender();
  if (renderable instanceof CodeRenderable) {
    renderable.wrapMode = "word";
    const detectLinks = renderable.onChunks;
    renderable.onChunks = async (chunks, chunkContext) => {
      const linked = detectLinks ? await detectLinks(chunks, chunkContext) : chunks;
      return styleLinkedChunks(linked ?? chunks, LINK_COLOR);
    };
  }
  return renderable;
};
