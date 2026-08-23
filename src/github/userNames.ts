import type { GitHubClient } from "./client";

export type GitHubUserDto = {
  login?: string | null;
  name?: string | null;
  node_id?: string | null;
};

type GraphQLProfile = { id?: string; login?: string; name?: string | null } | null;

const QUERY_CHUNK_SIZE = 100;
const PROFILE_NAMES_QUERY = `
  query ProfileNames($ids: [ID!]!) {
    nodes(ids: $ids) {
      ... on User { id login name }
    }
  }
`;

// Profile names change rarely. Keeping this per authenticated client avoids
// repeating the same lookup as the user moves between pull requests.
type CachedProfile = { name: string | null; expiresAt: number };
const NEGATIVE_CACHE_TTL_MS = 5 * 60_000;
const profileCache = new WeakMap<GitHubClient, Map<string, CachedProfile>>();

function clean(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

export function userDisplayName(user: GitHubUserDto | null | undefined): string {
  return clean(user?.name) ?? clean(user?.login) ?? "unknown";
}

function chunks<T>(values: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < values.length; index += size) result.push(values.slice(index, index + size));
  return result;
}

/** Resolve public profile names in bounded GraphQL batches, keyed by login. */
export async function fetchUserDisplayNames(
  client: GitHubClient,
  users: Array<GitHubUserDto | null | undefined>,
): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  const cache = profileCache.get(client) ?? new Map<string, CachedProfile>();
  profileCache.set(client, cache);
  const pending = new Map<string, string>();

  for (const user of users) {
    const login = clean(user?.login);
    if (!login) continue;
    const suppliedName = clean(user?.name);
    const nodeId = clean(user?.node_id);
    if (suppliedName) {
      result.set(login, suppliedName);
      if (nodeId) cache.set(nodeId, { name: suppliedName, expiresAt: Number.POSITIVE_INFINITY });
      continue;
    }
    if (!nodeId) continue;
    const cached = cache.get(nodeId);
    if (cached && cached.expiresAt > Date.now()) {
      if (cached.name) result.set(login, cached.name);
    } else {
      pending.set(nodeId, login);
    }
  }

  for (const ids of chunks([...pending.keys()], QUERY_CHUNK_SIZE)) {
    try {
      const page = await client.graphql<{ nodes?: GraphQLProfile[] }>(PROFILE_NAMES_QUERY, { ids });
      for (const [index, nodeId] of ids.entries()) {
        const name = clean(page.nodes?.[index]?.name);
        cache.set(nodeId, {
          name,
          expiresAt: name ? Number.POSITIVE_INFINITY : Date.now() + NEGATIVE_CACHE_TTL_MS,
        });
        const login = pending.get(nodeId);
        if (login && name) result.set(login, name);
      }
    } catch {
      // Names are presentation enrichment. Usernames remain authoritative and
      // usable when the profile lookup is unavailable.
    }
  }

  return result;
}

export const userNameQueries = { profiles: PROFILE_NAMES_QUERY } as const;
