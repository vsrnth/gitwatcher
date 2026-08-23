import type { GitHubClient } from "./client";
import type { CIStatus } from "../types";

/** The aggregate state GitHub exposes for a commit's status/check rollup. */
export type CIStatusState = CIStatus;

export type PullRequestRef = { repo: string; number: number };

/** Stable key shared by feed rows and CI enrichment results. */
export function ciStatusKey(ref: PullRequestRef): string {
  return `${ref.repo}#${ref.number}`;
}

/**
 * Keep the enrichment bounded to the queue's newest 100 unique PRs; chunking
 * also keeps generated
 * GraphQL documents comfortably below request-size/complexity limits.
 */
export const MAX_CI_PULL_REQUESTS = 100;
export const CI_QUERY_CHUNK_SIZE = 25;

type GraphQLCommit = {
  statusCheckRollup?: { state?: string | null } | null;
};

type GraphQLPullRequest = {
  commits?: { nodes?: Array<{ commit?: GraphQLCommit | null } | null> } | null;
} | null;

type GraphQLRepository = Record<string, GraphQLPullRequest | null> | null;

type CIQueryTarget = {
  key: string;
  repoAlias: string;
  pullAlias: string;
  owner: string;
  name: string;
  number: number;
};

export type CIStatusQuery = {
  query: string;
  targets: CIQueryTarget[];
};

function splitRepo(repo: string): { owner: string; name: string } | null {
  const slash = repo.indexOf("/");
  if (slash <= 0 || slash === repo.length - 1 || repo.indexOf("/", slash + 1) !== -1) return null;
  return { owner: repo.slice(0, slash), name: repo.slice(slash + 1) };
}

function chunks<T>(values: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < values.length; i += size) result.push(values.slice(i, i + size));
  return result;
}

function isCIStatusState(value: string | null | undefined): value is Exclude<CIStatusState, null> {
  return value === "ERROR" || value === "EXPECTED" || value === "FAILURE" || value === "PENDING" || value === "SUCCESS";
}

export function normalizeCIStatus(value: string | null | undefined): CIStatusState {
  return value === null || value === undefined ? null : isCIStatusState(value) ? value : null;
}

function dedupeRefs(refs: PullRequestRef[]): PullRequestRef[] {
  const result: PullRequestRef[] = [];
  const seen = new Set<string>();
  for (const ref of refs) {
    if (!ref || typeof ref.repo !== "string" || !Number.isInteger(ref.number) || ref.number <= 0) continue;
    if (!splitRepo(ref.repo)) continue;
    const key = ciStatusKey(ref);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(ref);
    if (result.length >= MAX_CI_PULL_REQUESTS) break;
  }
  return result;
}

/**
 * Build one GraphQL document for a bounded batch of PRs. The query asks only
 * for the newest commit and its aggregate rollup state; individual check-run
 * contexts are intentionally omitted from this queue-level enrichment.
 */
export function buildCIStatusQuery(refs: PullRequestRef[]): CIStatusQuery {
  const targets: CIQueryTarget[] = [];
  const repositoryBlocks = new Map<string, { owner: string; name: string; alias: string; pulls: CIQueryTarget[] }>();

  for (const [index, ref] of dedupeRefs(refs).entries()) {
    const parts = splitRepo(ref.repo);
    if (!parts) continue;
    let repository = repositoryBlocks.get(ref.repo);
    if (!repository) {
      repository = { owner: parts.owner, name: parts.name, alias: `repo${repositoryBlocks.size}`, pulls: [] };
      repositoryBlocks.set(ref.repo, repository);
    }
    const target: CIQueryTarget = {
      key: ciStatusKey(ref),
      repoAlias: repository.alias,
      pullAlias: `pull${index}`,
      owner: parts.owner,
      name: parts.name,
      number: ref.number,
    };
    targets.push(target);
    repository.pulls.push(target);
  }

  const lines = ["query LatestPullRequestCI {"];
  for (const repository of repositoryBlocks.values()) {
    lines.push(`  ${repository.alias}: repository(owner: ${JSON.stringify(repository.owner)}, name: ${JSON.stringify(repository.name)}) {`);
    for (const pull of repository.pulls) {
      lines.push(`    ${pull.pullAlias}: pullRequest(number: ${pull.number}) {`);
      lines.push("      commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }");
      lines.push("    }");
    }
    lines.push("  }");
  }
  lines.push("}");

  return { query: lines.join("\n"), targets };
}

function stateFromResponse(value: GraphQLPullRequest | null | undefined): CIStatusState {
  const state = value?.commits?.nodes?.[0]?.commit?.statusCheckRollup?.state;
  return normalizeCIStatus(state);
}

/**
 * Fetch aggregate CI state for up to 100 PRs. Missing/inaccessible PRs and
 * PRs without a commit rollup are represented as null rather than failing the
 * entire feed refresh.
 */
export async function fetchLatestCIStatuses(
  client: GitHubClient,
  refs: PullRequestRef[],
): Promise<Map<string, CIStatusState>> {
  const statuses = new Map<string, CIStatusState>();
  for (const batch of chunks(dedupeRefs(refs), CI_QUERY_CHUNK_SIZE)) {
    const { query, targets } = buildCIStatusQuery(batch);
    if (targets.length === 0) continue;
    const response = await client.graphql<Record<string, GraphQLRepository>>(query);
    for (const target of targets) {
      const repository = response[target.repoAlias];
      const pull = repository?.[target.pullAlias];
      statuses.set(target.key, stateFromResponse(pull));
    }
  }
  return statuses;
}
