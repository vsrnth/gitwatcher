import type { CliRenderer } from "@opentui/core";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export type HunkReviewLaunchOptions = {
  renderer: Pick<CliRenderer, "suspend" | "resume">;
  repo: string;
  number: number;
  patch: string;
  cwd?: string;
};

export type HunkReviewLaunchResult = {
  exitCode: number;
};

export type HunkReviewLauncher = (
  options: HunkReviewLaunchOptions,
) => Promise<HunkReviewLaunchResult>;

type HunkSpawnOptions = {
  cwd: string;
  env: Record<string, string | undefined>;
  stdin: "inherit";
  stdout: "inherit";
  stderr: "inherit";
};

type HunkSpawn = (
  command: string[],
  options: HunkSpawnOptions,
) => { exited: Promise<number> };

type HunkLaunchDependencies = {
  spawn?: HunkSpawn;
};

function packagePath(specifier: string): string {
  return fileURLToPath(import.meta.resolve(specifier));
}

/**
 * Hand terminal ownership to the full Hunk review app for one pull request.
 *
 * The GitHub review extension receives only the fixed PR identity. GitHub
 * authentication remains owned by `gh`, and the patch lives in a private
 * temporary directory for the lifetime of the child process.
 */
export async function launchHunkReview(
  options: HunkReviewLaunchOptions,
  dependencies: HunkLaunchDependencies = {},
): Promise<HunkReviewLaunchResult> {
  const hunkPackage = packagePath("hunkdiff/package.json");
  const hunkPackageDir = dirname(hunkPackage);
  const nodeModulesDir = dirname(hunkPackageDir);
  const hunkBin = join(hunkPackageDir, "bin", "hunk.cjs");
  const extensionDir = dirname(packagePath("hunk-gh-review/package.json"));
  const tempDir = await mkdtemp(join(tmpdir(), "gitwatcher-hunk-"));
  const patchPath = join(tempDir, `pr-${options.number}.patch`);
  const spawn = dependencies.spawn ?? (Bun.spawn as unknown as HunkSpawn);
  let suspended = false;

  try {
    await writeFile(patchPath, options.patch, { encoding: "utf8", mode: 0o600 });
    options.renderer.suspend();
    suspended = true;

    const child = spawn(
      [hunkBin, "patch", patchPath, "--extension", extensionDir],
      {
        cwd: options.cwd ?? process.cwd(),
        env: {
          ...process.env,
          GH_PR_REPO: options.repo,
          GH_PR_NUMBER: String(options.number),
          PATH: [join(nodeModulesDir, ".bin"), process.env.PATH].filter(Boolean).join(delimiter),
        },
        stdin: "inherit",
        stdout: "inherit",
        stderr: "inherit",
      },
    );
    const exitCode = await child.exited;
    if (exitCode !== 0) throw new Error(`Hunk exited with status ${exitCode}`);
    return { exitCode };
  } finally {
    try {
      await rm(tempDir, { recursive: true, force: true });
    } finally {
      if (suspended) options.renderer.resume();
    }
  }
}
