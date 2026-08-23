import type { GitHubClient } from "./client";

/** The common response shape returned by GitHub after creating a comment. */
export type CreatedComment = {
  id: number;
  body?: string;
  html_url?: string;
  user?: { login?: string } | null;
  created_at?: string;
  updated_at?: string;
};

/** Add a comment to the pull request's general conversation timeline. */
export function postGeneralComment(
  client: GitHubClient,
  repo: string,
  number: number,
  body: string,
): Promise<CreatedComment> {
  return client.post<CreatedComment>(`/repos/${repo}/issues/${number}/comments`, { body });
}

/** Reply to a top-level inline review comment thread. */
export function replyToReviewThread(
  client: GitHubClient,
  repo: string,
  number: number,
  rootCommentId: number,
  body: string,
): Promise<CreatedComment> {
  return client.post<CreatedComment>(
    `/repos/${repo}/pulls/${number}/comments/${rootCommentId}/replies`,
    { body },
  );
}
