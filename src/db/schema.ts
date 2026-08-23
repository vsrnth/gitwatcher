import type { Database } from "bun:sqlite";

export const SCHEMA_VERSION = 1;

export class SchemaMismatchError extends Error {
  constructor(public readonly found: number) {
    super(`schema version mismatch: found ${found}, expected ${SCHEMA_VERSION}`);
  }
}

const DDL = `
CREATE TABLE IF NOT EXISTS prs (
  repo TEXT NOT NULL, number INTEGER NOT NULL, title TEXT NOT NULL, author TEXT NOT NULL,
  body TEXT, comments INTEGER NOT NULL DEFAULT 0, html_url TEXT NOT NULL,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  labels_json TEXT NOT NULL DEFAULT '[]',
  attention_json TEXT,
  ci_status TEXT,
  seen_at TEXT, detail_updated_at TEXT,
  PRIMARY KEY (repo, number)
);
CREATE TABLE IF NOT EXISTS pr_feeds (
  feed TEXT NOT NULL, repo TEXT NOT NULL, number INTEGER NOT NULL,
  PRIMARY KEY (feed, repo, number)
);
CREATE TABLE IF NOT EXISTS timeline_entries (
  id TEXT NOT NULL, repo TEXT NOT NULL, number INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('body','comment','review')),
  author TEXT NOT NULL, submitted_at TEXT NOT NULL, text TEXT NOT NULL,
  PRIMARY KEY (repo, number, id)
);
CREATE INDEX IF NOT EXISTS idx_timeline_pr ON timeline_entries(repo, number, submitted_at);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`;

function ensureCompatiblePrColumns(db: Database): void {
  const columns = db.query<{ name: string }, []>("PRAGMA table_info(prs)").all();
  if (!columns.some((column) => column.name === "labels_json")) {
    // This is a compatible in-place migration for schema version 1 databases.
    // Existing PR rows get the empty-list default and all other cached data is
    // left untouched.
    db.run("ALTER TABLE prs ADD COLUMN labels_json TEXT NOT NULL DEFAULT '[]'");
  }
  if (!columns.some((column) => column.name === "attention_json")) {
    db.run("ALTER TABLE prs ADD COLUMN attention_json TEXT");
  }
  if (!columns.some((column) => column.name === "ci_status")) {
    db.run("ALTER TABLE prs ADD COLUMN ci_status TEXT");
  }
}

export function applySchema(db: Database): void {
  db.run("PRAGMA journal_mode=WAL");
  const hasMeta = db
    .query<unknown, []>("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'meta'")
    .get();
  if (hasMeta) {
    const row = db.query<{ value: string }, []>("SELECT value FROM meta WHERE key = 'schema_version'").get();
    if (row) {
      const found = Number(row.value);
      if (found !== SCHEMA_VERSION) throw new SchemaMismatchError(found);
      ensureCompatiblePrColumns(db);
      return;
    }
  }
  db.run(DDL);
  db.run("INSERT INTO meta (key, value) VALUES ('schema_version', ?)", [String(SCHEMA_VERSION)]);
}
