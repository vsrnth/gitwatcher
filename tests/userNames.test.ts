import { expect, test } from "bun:test";
import type { GitHubClient } from "../src/github/client";
import { fetchUserDisplayNames, userDisplayName } from "../src/github/userNames";

test("userDisplayName prefers a public name and falls back to login", () => {
  expect(userDisplayName({ login: "octocat", name: "  Mona Lisa  " })).toBe("Mona Lisa");
  expect(userDisplayName({ login: "octocat", name: "  " })).toBe("octocat");
  expect(userDisplayName(null)).toBe("unknown");
});

test("fetchUserDisplayNames batches node IDs, deduplicates, and caches results", async () => {
  const calls: Array<{ query: string; ids: unknown }> = [];
  const client = {
    graphql: async (query: string, variables: { ids?: unknown }) => {
      calls.push({ query, ids: variables.ids });
      return { nodes: [
        { id: "U_1", login: "alice", name: "Alice Example" },
        { id: "U_2", login: "bob", name: null },
      ] };
    },
  } as unknown as GitHubClient;

  const first = await fetchUserDisplayNames(client, [
    { login: "alice", node_id: "U_1" },
    { login: "alice", node_id: "U_1" },
    { login: "bob", node_id: "U_2" },
  ]);
  const second = await fetchUserDisplayNames(client, [{ login: "alice", node_id: "U_1" }]);

  expect(first).toEqual(new Map([["alice", "Alice Example"]]));
  expect(second).toEqual(new Map([["alice", "Alice Example"]]));
  expect(calls).toHaveLength(1);
  expect(calls[0]!.ids).toEqual(["U_1", "U_2"]);
  expect(calls[0]!.query).toContain("nodes(ids: $ids)");
});

test("fetchUserDisplayNames keeps supplied names and tolerates GraphQL failure", async () => {
  let calls = 0;
  const client = {
    graphql: async () => {
      calls++;
      throw new Error("unavailable");
    },
  } as unknown as GitHubClient;

  const names = await fetchUserDisplayNames(client, [
    { login: "known", name: "Known Name", node_id: "U_1" },
    { login: "fallback", node_id: "U_2" },
  ]);

  expect(names).toEqual(new Map([["known", "Known Name"]]));
  expect(calls).toBe(1);
});

test("fetchUserDisplayNames splits more than 100 profiles into bounded batches", async () => {
  const batches: string[][] = [];
  const client = {
    graphql: async (_query: string, variables: { ids: string[] }) => {
      batches.push(variables.ids);
      return { nodes: variables.ids.map((id) => ({ id, login: id, name: `Name ${id}` })) };
    },
  } as unknown as GitHubClient;
  const users = Array.from({ length: 101 }, (_, index) => ({
    login: `user-${index}`,
    node_id: `U_${index}`,
  }));

  const names = await fetchUserDisplayNames(client, users);

  expect(batches.map((batch) => batch.length)).toEqual([100, 1]);
  expect(names.size).toBe(101);
  expect(names.get("user-100")).toBe("Name U_100");
});
