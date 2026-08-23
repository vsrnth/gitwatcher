import { expect, test } from "bun:test";
import { RGBA, TextAttributes, type TextChunk } from "@opentui/core";
import { styleLinkedChunks } from "../src/ui/markdownLinks";

const chunk = (text: string, extra: Partial<TextChunk> = {}): TextChunk => ({
  __isChunk: true,
  text,
  ...extra,
});

test("styleLinkedChunks styles native and bare URL links with metadata", () => {
  const styled = styleLinkedChunks(
    [
      chunk("docs", { link: { url: "https://example.com/docs" } }),
      chunk(" and https://example.com/raw."),
    ],
    RGBA.fromHex("#58a6ff"),
  );

  expect(styled.map((item) => item.text)).toEqual(["docs", " and ", "https://example.com/raw", "."]);
  expect(styled[0]?.link).toEqual({ url: "https://example.com/docs" });
  expect(styled[1]?.link).toBeUndefined();
  expect(styled[2]?.link).toEqual({ url: "https://example.com/raw" });
  expect(styled[2]?.attributes).toBe(TextAttributes.UNDERLINE);
});
