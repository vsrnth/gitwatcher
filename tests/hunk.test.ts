import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { delimiter } from "node:path";
import { launchHunkReview } from "../src/hunk";

describe("launchHunkReview", () => {
  test("hands the terminal to Hunk with a private patch and fixed PR identity", async () => {
    const events: string[] = [];
    let command: string[] = [];
    let patchPath = "";
    let childOptions: {
      cwd: string;
      env: Record<string, string | undefined>;
      stdin: "inherit";
      stdout: "inherit";
      stderr: "inherit";
    } | null = null;

    const result = await launchHunkReview(
      {
        renderer: {
          suspend: () => events.push("suspend"),
          resume: () => events.push("resume"),
        },
        repo: "octo/widgets",
        number: 42,
        patch: "diff --git a/a.ts b/a.ts\n",
        cwd: "/tmp/review-cwd",
      },
      {
        spawn: (nextCommand, options) => {
          events.push("spawn");
          command = nextCommand;
          childOptions = options;
          patchPath = nextCommand[2]!;
          expect(readFileSync(patchPath, "utf8")).toBe("diff --git a/a.ts b/a.ts\n");
          return { exited: Promise.resolve(0) };
        },
      },
    );

    expect(result).toEqual({ exitCode: 0 });
    expect(events).toEqual(["suspend", "spawn", "resume"]);
    expect(command[0]).toEndWith("/node_modules/hunkdiff/bin/hunk.cjs");
    expect(command.slice(1, 3)).toEqual(["patch", patchPath]);
    expect(command[3]).toBe("--extension");
    expect(command[4]).toEndWith("/node_modules/hunk-gh-review");
    expect(childOptions).not.toBeNull();
    expect(childOptions!.cwd).toBe("/tmp/review-cwd");
    expect(childOptions!.env.GH_PR_REPO).toBe("octo/widgets");
    expect(childOptions!.env.GH_PR_NUMBER).toBe("42");
    expect(childOptions!.env.PATH?.split(delimiter)[0]).toEndWith("/node_modules/.bin");
    expect(childOptions).toMatchObject({ stdin: "inherit", stdout: "inherit", stderr: "inherit" });
    expect(existsSync(patchPath)).toBe(false);
  });

  test("resumes gitwatcher and removes the patch when Hunk fails", async () => {
    const events: string[] = [];
    let patchPath = "";

    await expect(launchHunkReview(
      {
        renderer: {
          suspend: () => events.push("suspend"),
          resume: () => events.push("resume"),
        },
        repo: "octo/widgets",
        number: 7,
        patch: "patch",
      },
      {
        spawn: (command) => {
          patchPath = command[2]!;
          return { exited: Promise.resolve(9) };
        },
      },
    )).rejects.toThrow("Hunk exited with status 9");

    expect(events).toEqual(["suspend", "resume"]);
    expect(existsSync(patchPath)).toBe(false);
  });
});
