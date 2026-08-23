import { expect, test } from "bun:test";
import { githubHtmlToMarkdown } from "../src/ui/githubHtml";

test("converts GitHub details changelog HTML into readable Markdown", () => {
  const body = [
    "<details>",
    "<summary>Changelog</summary>",
    '<p><em>Sourced from <a href="https://example.com/changelog">the changelog</a>.</em></p>',
    "<blockquote>",
    "<h2>7.0.0</h2>",
    "<h3>Major Changes</h3>",
    "<ul><li><p>Remove the original <code>defer</code> implementation.</p></li></ul>",
    "</blockquote>",
    "</details>",
  ].join("\n");

  expect(githubHtmlToMarkdown(body)).toBe([
    "### Changelog",
    "",
    "*Sourced from [the changelog](https://example.com/changelog).*",
    "",
    "## 7.0.0",
    "",
    "### Major Changes",
    "",
    "- Remove the original `defer` implementation.",
  ].join("\n"));
});

test("preserves Markdown code spans and fenced source verbatim", () => {
  const body = [
    "Visible <strong>markup</strong> and `literal <em>HTML</em>`.",
    "",
    "```html",
    "<strong>source</strong>",
    "```",
  ].join("\n");

  expect(githubHtmlToMarkdown(body)).toBe([
    "Visible **markup** and `literal <em>HTML</em>`. ".trimEnd(),
    "",
    "```html",
    "<strong>source</strong>",
    "```",
  ].join("\n"));
});

test("supports links, images, lists, breaks, and drops unsafe HTML", () => {
  const body = [
    "<ol><li>one</li><li>two<br>lines</li></ol>",
    '<img alt="logo" src="https://example.com/logo.png">',
    '<a href="javascript:alert(1)">unsafe</a>',
    "<script>doNotShow()</script>",
  ].join("\n");

  expect(githubHtmlToMarkdown(body)).toBe([
    "1. one",
    "2. two",
    "lines",
    "",
    "![logo](https://example.com/logo.png)",
    "unsafe",
  ].join("\n"));
});
