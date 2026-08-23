import { EventEmitter } from "node:events";
import { expect, test } from "bun:test";
import { findHunk, HunkProcessError, launchHunkPatch, type HunkDeps } from "../src/hunk";

const tempDir = "/tmp/gitwatcher-hunk-test";

function fakeDeps(exitCode: number | null, hooks?: { onSpawn?: (command: string, args: string[], options: object) => void }): HunkDeps & { written: string | null; removed: string | null } {
  const deps = {
    written: null as string | null,
    removed: null as string | null,
    which: () => "/opt/bin/hunk",
    mkdtemp: async () => tempDir,
    writeFile: async (_path: string, data: string) => {
      deps.written = data;
    },
    rm: async (path: string) => {
      deps.removed = path;
    },
    spawn: (command: string, args: string[], options: object) => {
      hooks?.onSpawn?.(command, args, options);
      const child = new EventEmitter();
      queueMicrotask(() => child.emit("close", exitCode));
      return child;
    },
  } as unknown as HunkDeps & { written: string | null; removed: string | null };
  return deps;
}

test("findHunk uses the injected executable lookup", () => {
  expect(findHunk({ which: (command) => (command === "hunk" ? "/bin/hunk" : null) })).toBe("/bin/hunk");
  expect(findHunk({ which: () => null })).toBeNull();
});

test("launchHunkPatch writes a patch and invokes hunk patch with inherited stdio", async () => {
  const calls: { command: string; args: string[]; options: object }[] = [];
  const deps = fakeDeps(0, { onSpawn: (command, args, options) => calls.push({ command, args, options }) });
  const events: string[] = [];

  await launchHunkPatch("diff --git a/a b/a\n", { suspend: () => events.push("suspend"), resume: () => events.push("resume") }, "/opt/bin/hunk", deps);

  expect(deps.written).toBe("diff --git a/a b/a\n");
  expect(calls).toEqual([{ command: "/opt/bin/hunk", args: ["patch", `${tempDir}/changes.patch`], options: { stdio: "inherit" } }]);
  expect(events).toEqual(["suspend", "resume"]);
  expect(deps.removed).toBe(tempDir);
});

test("launchHunkPatch resumes and cleans up when hunk exits unsuccessfully", async () => {
  const deps = fakeDeps(7);
  const events: string[] = [];

  await expect(
    launchHunkPatch("patch", { suspend: () => events.push("suspend"), resume: () => events.push("resume") }, "/opt/bin/hunk", deps),
  ).rejects.toBeInstanceOf(HunkProcessError);
  expect(events).toEqual(["suspend", "resume"]);
  expect(deps.removed).toBe(tempDir);
});

test("launchHunkPatch resumes and cleans up when hunk fails to start", async () => {
  const deps = fakeDeps(0);
  deps.spawn = () => {
    const child = new EventEmitter();
    queueMicrotask(() => child.emit("error", new Error("spawn failed")));
    return child as unknown as ReturnType<HunkDeps["spawn"]>;
  };
  const events: string[] = [];

  await expect(
    launchHunkPatch("patch", { suspend: () => events.push("suspend"), resume: () => events.push("resume") }, "/opt/bin/hunk", deps),
  ).rejects.toThrow("spawn failed");
  expect(events).toEqual(["suspend", "resume"]);
  expect(deps.removed).toBe(tempDir);
});

test("launchHunkPatch rejects a missing binary before creating a temp file", async () => {
  const deps = fakeDeps(0);
  deps.mkdtemp = async () => {
    throw new Error("mkdtemp should not run");
  };

  await expect(launchHunkPatch("patch", { suspend: () => {}, resume: () => {} }, null, deps)).rejects.toThrow("hunk is not installed");
  expect(deps.removed).toBeNull();
});
