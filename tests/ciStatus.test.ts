import { describe, expect, test } from "bun:test";
import type { GitHubClient } from "../src/github/client";
import {
  buildCIStatusQuery,
  ciStatusKey,
  CI_QUERY_CHUNK_SIZE,
  fetchLatestCIStatuses,
  MAX_CI_PULL_REQUESTS,
} from "../src/github/ciStatus";

describe("ciStatus", () => {
  test("uses stable repository/number keys", () => {
    expect(ciStatusKey({ repo: "octo/widget", number: 42 })).toBe("octo/widget#42");
  });

  test("builds one bounded query grouped by repository", () => {
    const { query, targets } = buildCIStatusQuery([
      { repo: "octo/widget", number: 2 },
      { repo: "octo/widget", number: 1 },
      { repo: "acme/portal", number: 8 },
      { repo: "octo/widget", number: 2 },
      { repo: "malformed", number: 9 },
    ]);

    expect(targets.map((target) => target.key)).toEqual([
      "octo/widget#2",
      "octo/widget#1",
      "acme/portal#8",
    ]);
    expect(query).toContain("repo0: repository(owner: \"octo\", name: \"widget\")");
    expect(query).toContain("repo1: repository(owner: \"acme\", name: \"portal\")");
    expect(query).toContain("pull0: pullRequest(number: 2)");
    expect(query).toContain("commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }");
    expect(query).not.toContain("malformed");
  });

  test("maps latest aggregate states, including missing rollups", async () => {
    const queries: string[] = [];
    const client = {
      graphql: async (query: string) => {
        queries.push(query);
        return {
          repo0: {
            pull0: { commits: { nodes: [{ commit: { statusCheckRollup: { state: "SUCCESS" } } }] } },
            pull1: { commits: { nodes: [{ commit: { statusCheckRollup: { state: "PENDING" } } }] } },
            pull2: { commits: { nodes: [{ commit: { statusCheckRollup: null } }] } },
            pull3: null,
          },
        };
      },
    } as unknown as GitHubClient;

    const result = await fetchLatestCIStatuses(client, [
      { repo: "octo/widget", number: 1 },
      { repo: "octo/widget", number: 2 },
      { repo: "octo/widget", number: 3 },
      { repo: "octo/widget", number: 4 },
    ]);

    expect(result).toEqual(new Map([
      ["octo/widget#1", "SUCCESS"],
      ["octo/widget#2", "PENDING"],
      ["octo/widget#3", null],
      ["octo/widget#4", null],
    ]));
    expect(queries).toHaveLength(1);
  });

  test("chunks and caps requests at 100 PRs", async () => {
    const queries: string[] = [];
    const client = {
      graphql: async (query: string) => {
        queries.push(query);
        const response: Record<string, unknown> = {};
        for (const repoAlias of [...query.matchAll(/(repo\d+): repository/g)].map((match) => match[1])) {
          response[repoAlias!] = {};
        }
        return response;
      },
    } as unknown as GitHubClient;
    const refs = Array.from({ length: MAX_CI_PULL_REQUESTS + 20 }, (_, index) => ({
      repo: "octo/widget",
      number: index + 1,
    }));

    const result = await fetchLatestCIStatuses(client, refs);

    expect(result.size).toBe(MAX_CI_PULL_REQUESTS);
    expect(queries).toHaveLength(Math.ceil(MAX_CI_PULL_REQUESTS / CI_QUERY_CHUNK_SIZE));
    expect(queries.every((query) => (query.match(/pull\d+: pullRequest/g) ?? []).length <= CI_QUERY_CHUNK_SIZE)).toBe(true);
  });

  test("normalizes unknown GitHub states to null", async () => {
    const client = {
      graphql: async () => ({ repo0: { pull0: { commits: { nodes: [{ commit: { statusCheckRollup: { state: "UNKNOWN" } } }] } } } }),
    } as unknown as GitHubClient;

    await expect(fetchLatestCIStatuses(client, [{ repo: "octo/widget", number: 1 }])).resolves.toEqual(
      new Map([["octo/widget#1", null]]),
    );
  });
});
