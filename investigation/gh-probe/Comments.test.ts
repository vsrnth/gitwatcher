import { expect, test } from "nsh/test";

// Model one account, after the initial baseline. Both discovery paths must
// normalize to the same GitHub node IDs, including across overlapping pages.
type Comment = { id: string; viewerDidAuthor: boolean };
type Inbox = { known: string[]; pending: string[] };

function ingest(previous: Inbox, events: Comment[]): Inbox {
  const known = new Set(previous.known);
  const pending = [...previous.pending];
  for (const event of events) {
    if (known.has(event.id)) continue;
    known.add(event.id);
    if (!event.viewerDidAuthor) pending.push(event.id);
  }
  return { known: [...known], pending };
}

const empty: Inbox = { known: [], pending: [] };
const first = { id: "reply-1", viewerDidAuthor: false };
const second = { id: "reply-2", viewerDidAuthor: false };

test("two replies under one notification both stay pending", () => {
  const inbox = ingest(empty, [first, second, { id: "mine", viewerDidAuthor: true }]);
  expect(inbox.pending).toEqual(["reply-1", "reply-2"]);
});

test("a direct scan fills a gap even if the notification was already read", () => {
  const fromNotifications = ingest(empty, []);
  const afterScan = ingest(fromNotifications, [first]);
  const afterReplay = ingest(afterScan, [first, second, first]);
  expect(afterReplay.pending).toEqual(["reply-1", "reply-2"]);
});

test("acknowledging a snapshot keeps a concurrent reply and ignores replay", () => {
  const original = ingest(empty, [first]);
  const latest = ingest(original, [second]);
  const pending = latest.pending.filter(id => !original.pending.includes(id));
  const restored = JSON.parse(JSON.stringify({ ...latest, pending }));
  expect(ingest(restored, [first, second]).pending).toEqual(["reply-2"]);
});
