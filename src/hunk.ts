import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn, type ChildProcess, type SpawnOptions } from "node:child_process";

export class HunkUnavailableError extends Error {
  constructor() {
    super("hunk is not installed");
    this.name = "HunkUnavailableError";
  }
}

export class HunkProcessError extends Error {
  exitCode: number | null;

  constructor(exitCode: number | null) {
    super(`hunk exited with code ${exitCode ?? "unknown"}`);
    this.name = "HunkProcessError";
    this.exitCode = exitCode;
  }
}

type HunkChild = Pick<ChildProcess, "once">;

export type HunkDeps = {
  which: (command: string) => string | null | undefined;
  mkdtemp: (prefix: string) => Promise<string>;
  writeFile: (path: string, data: string, encoding: "utf8") => Promise<void>;
  rm: (path: string, options: { recursive: true; force: true }) => Promise<void>;
  spawn: (command: string, args: string[], options: SpawnOptions) => HunkChild;
};

export type HunkTerminal = {
  suspend: () => void;
  resume: () => void;
};

export const defaultHunkDeps: HunkDeps = {
  which: (command) => Bun.which(command),
  mkdtemp,
  writeFile,
  rm,
  spawn,
};

export function findHunk(deps: Pick<HunkDeps, "which"> = defaultHunkDeps): string | null {
  return deps.which("hunk") ?? null;
}

function waitForHunk(child: HunkChild): Promise<number | null> {
  return new Promise((resolve, reject) => {
    let settled = false;
    child.once("error", (error: unknown) => {
      if (settled) return;
      settled = true;
      reject(error);
    });
    child.once("close", (code: number | null) => {
      if (settled) return;
      settled = true;
      resolve(code);
    });
  });
}

/** Write a patch to a private temp file, suspend the TUI, and run Hunk interactively. */
export async function launchHunkPatch(
  patch: string,
  terminal: HunkTerminal,
  binary: string | null = findHunk(),
  deps: HunkDeps = defaultHunkDeps,
): Promise<void> {
  if (!binary) throw new HunkUnavailableError();

  let tempDir: string | null = null;
  let suspended = false;
  try {
    tempDir = await deps.mkdtemp(join(tmpdir(), "gitwatcher-hunk-"));
    const patchPath = join(tempDir, "changes.patch");
    await deps.writeFile(patchPath, patch, "utf8");

    terminal.suspend();
    suspended = true;
    const child = deps.spawn(binary, ["patch", patchPath], { stdio: "inherit" });
    const exitCode = await waitForHunk(child);
    if (exitCode !== 0) throw new HunkProcessError(exitCode);
  } finally {
    try {
      if (suspended) terminal.resume();
    } finally {
      if (tempDir !== null) await deps.rm(tempDir, { recursive: true, force: true });
    }
  }
}
