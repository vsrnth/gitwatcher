import { execFile } from "node:child_process";

export class NoAuthError extends Error {
  constructor() {
    super("No GitHub token found. Set GH_TOKEN or GITHUB_TOKEN, or run `gh auth login`.");
    this.name = "NoAuthError";
  }
}

export class ApiError extends Error {
  status: number;
  path: string;
  constructor(status: number, path: string) {
    const guidance = status === 401
      ? ". Check GH_TOKEN/GITHUB_TOKEN or run `gh auth login`."
      : status === 404
        ? ". The resource may be missing or inaccessible to your token."
        : status === 422
          ? ". GitHub rejected the request; review the submitted comment or target."
          : ".";
    super(`GitHub API ${status} on ${path}${guidance}`);
    this.name = "ApiError";
    this.status = status;
    this.path = path;
  }
}

export class RateLimitError extends Error {
  retryAfterSec: number | null;
  constructor(retryAfterSec: number | null) {
    super(retryAfterSec === null ? "GitHub rate limit exceeded" : `GitHub rate limit exceeded, retry after ${retryAfterSec}s`);
    this.name = "RateLimitError";
    this.retryAfterSec = retryAfterSec;
  }
}

export type SleepFn = (ms: number) => Promise<void>;

export type GraphQLVariables = Record<string, unknown>;

const defaultSleep: SleepFn = async (ms) => {
  await Bun.sleep(ms);
};

/** Overridable so tests never wait real time; restore via setSleepFnForTests(defaultSleep). */
export let sleep: SleepFn = defaultSleep;

export function setSleepFnForTests(fn: SleepFn): void {
  sleep = fn;
}

const MAX_RETRIES = 3;
const BACKOFF_MS = [1000, 2000, 4000];
const REQUEST_TIMEOUT_MS = 15_000;
const RETRY_AFTER_WAIT_CAP_SEC = 30;

function ghTokenFromEnv(env: Record<string, string | undefined>): string | undefined {
  return env.GH_TOKEN?.trim() || env.GITHUB_TOKEN?.trim() || undefined;
}

async function runGhDefault(args: string[]): Promise<string> {
  const { promise, resolve, reject } = Promise.withResolvers<string>();
  execFile("gh", args, { timeout: 5000 }, (err, stdout) => (err ? reject(err) : resolve(stdout)));
  return promise;
}

export class GitHubClient {
  rateLimit: { remaining: number; resetEpochSec: number } | null = null;
  #token: string;

  constructor(token: string) {
    this.#token = token;
  }

  static async resolveToken(
    env?: Record<string, string | undefined>,
    runGh?: (args: string[]) => Promise<string>,
  ): Promise<string> {
    const fromEnv = ghTokenFromEnv(env ?? process.env);
    if (fromEnv) return fromEnv;
    try {
      const out = await (runGh ?? runGhDefault)(["auth", "token"]);
      const trimmed = out.trim();
      if (trimmed) return trimmed;
    } catch {
      // fall through to NoAuthError
    }
    throw new NoAuthError();
  }

  async api<T>(path: string): Promise<T> {
    return this.#request(path, "application/vnd.github+json", (res) => res.json() as Promise<T>);
  }

  /** Execute an authenticated GraphQL query against GitHub's API. */
  async graphql<T>(query: string, variables: GraphQLVariables = {}): Promise<T> {
    return this.#request(
      "/graphql",
      "application/json",
      async (res) => {
        const payload = await res.json() as { data?: T; errors?: unknown[] };
        if (payload.errors?.length || payload.data === undefined) {
          throw new Error("GitHub GraphQL query failed");
        }
        return payload.data;
      },
      {
        method: "POST",
        body: JSON.stringify({ query, variables }),
        headers: { "Content-Type": "application/json" },
      },
    );
  }

  /**
   * Send a JSON mutation to GitHub.
   *
   * Mutations intentionally make one request only. A timeout or a transient
   * 5xx can happen after GitHub accepted the mutation, so retrying here could
   * create duplicate comments.
   */
  async post<T>(path: string, body: unknown): Promise<T> {
    return this.#request(path, "application/vnd.github+json", (res) => res.json() as Promise<T>, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
      retry: false,
    });
  }

  /** Fetch a GitHub endpoint as authenticated plain text (used for raw diffs). */
  async text(path: string): Promise<string> {
    return this.#request(path, "application/vnd.github.diff", (res) => res.text());
  }

  async #request<T>(
    path: string,
    accept: string,
    parse: (res: Response) => Promise<T>,
    options: { method?: "GET" | "POST"; body?: string; headers?: Record<string, string>; retry?: boolean } = {},
  ): Promise<T> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.#token}`,
      Accept: accept,
      "X-GitHub-Api-Version": "2026-03-10",
      "User-Agent": "gitwatcher",
      ...options.headers,
    };
    const retry = options.retry ?? true;
    let attempt = 0;
    let waitedOnRetryAfter = false;

    for (;;) {
      let res: Response;
      try {
        res = await fetch(`https://api.github.com${path}`, {
          method: options.method ?? "GET",
          headers,
          ...(options.body === undefined ? {} : { body: options.body }),
          redirect: "follow",
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
      } catch (err) {
        if (retry && attempt < MAX_RETRIES) {
          await sleep(BACKOFF_MS[attempt]);
          attempt++;
          continue;
        }
        throw err;
      }

      this.#recordRateLimit(res);

      if (res.status === 403 || res.status === 429) {
        const raw = res.headers.get("retry-after");
        const retryAfterSec = raw === null ? NaN : Number(raw);
        if (retry && !waitedOnRetryAfter && Number.isFinite(retryAfterSec) && retryAfterSec >= 0 && retryAfterSec <= RETRY_AFTER_WAIT_CAP_SEC) {
          waitedOnRetryAfter = true;
          await sleep(retryAfterSec * 1000);
          continue;
        }
        throw new RateLimitError(Number.isFinite(retryAfterSec) && retryAfterSec >= 0 ? retryAfterSec : null);
      }

      if (!res.ok) {
        if (retry && res.status >= 500 && attempt < MAX_RETRIES) {
          await sleep(BACKOFF_MS[attempt]);
          attempt++;
          continue;
        }
        throw new ApiError(res.status, path);
      }

      return parse(res);
    }
  }

  #recordRateLimit(res: Response): void {
    const remaining = res.headers.get("x-ratelimit-remaining");
    const resetEpochSec = res.headers.get("x-ratelimit-reset");
    if (remaining === null || resetEpochSec === null) return;
    this.rateLimit = { remaining: Number(remaining), resetEpochSec: Number(resetEpochSec) };
  }
}
