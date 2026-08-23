import type { PRStack } from "./github/stack";

export const FEEDS = ["review_requested", "mentions", "mine", "involves", "all"] as const;
export type Feed = (typeof FEEDS)[number];
export type PRLabel = { name: string; color: string };
export type PRSummary = {
  repo: string; number: number; title: string; author: string;
  comments: number; htmlUrl: string; createdAt: string; updatedAt: string;
  labels: PRLabel[];
  stack?: PRStack | null;
};
export type PRRow = PRSummary & { unread: boolean; feeds: Feed[] };
export type TimelineEntryKind = "body" | "comment" | "review";
export type TimelineEntry = { id: string; kind: TimelineEntryKind; author: string; submittedAt: string; text: string };
export type FeedDelta = { newCount: number; bumpedCount: number; samples: string[] };
