import type { PRStack } from "./github/stack";

export const FEEDS = ["review_requested", "mentions", "mine", "involves", "unresolved"] as const;
export type Feed = (typeof FEEDS)[number];
export type PRLabel = { name: string; color: string };
export type PRAttention = { unresolvedThreads: number; failingCI: boolean };
export type CIStatus = "ERROR" | "EXPECTED" | "FAILURE" | "PENDING" | "SUCCESS" | null;
export type PRSummary = {
  repo: string; number: number; title: string; author: string;
  comments: number; htmlUrl: string; createdAt: string; updatedAt: string;
  labels: PRLabel[];
  /** undefined means CI has not been fetched; null means GitHub has no rollup. */
  ciStatus?: CIStatus;
  stack?: PRStack | null;
  attention?: PRAttention;
};
export type PRRow = PRSummary & { unread: boolean; feeds: Feed[] };
export type TimelineEntryKind = "body" | "comment" | "review";
export type TimelineEntry = { id: string; kind: TimelineEntryKind; author: string; submittedAt: string; text: string };
export type FeedDelta = { newCount: number; bumpedCount: number; samples: string[] };
