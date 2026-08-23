import { SyntaxStyle } from "@opentui/core";
import { C } from "./theme";

/** Shared GitHub-inspired theme for markdown and fenced source blocks. */
export const MARKDOWN_SYNTAX_STYLE = SyntaxStyle.fromStyles({
  default: { fg: C.fg },
  keyword: { fg: C.purple, bold: true },
  string: { fg: C.green },
  comment: { fg: C.dim, italic: true },
  number: { fg: C.repoGold },
  boolean: { fg: C.repoGold },
  constant: { fg: C.repoGold },
  function: { fg: C.blue },
  method: { fg: C.blue },
  constructor: { fg: C.blue },
  type: { fg: C.accent },
  property: { fg: C.repoBlue },
  attribute: { fg: C.repoBlue },
  tag: { fg: C.repoPink },
  operator: { fg: C.repoPink },
  punctuation: { fg: C.dim },
  variable: { fg: C.fg },
  escape: { fg: C.accent },
  "markup.raw": { fg: C.green, bg: C.panel },
  "markup.heading": { fg: C.accent, bold: true },
  "markup.strong": { fg: C.fg, bold: true },
  "markup.italic": { fg: C.fg, italic: true },
  "markup.quote": { fg: C.dim, italic: true },
  "markup.link": { fg: C.blue, underline: true },
  "markup.link.label": { fg: C.blue, underline: true },
  "markup.link.url": { fg: C.blue, underline: true },
  "markup.list": { fg: C.accent },
  "markup.strikethrough": { fg: C.dim, dim: true },
});
