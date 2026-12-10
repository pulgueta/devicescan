import { describe, expect, test } from "bun:test";

import type { BackupExclusion } from "@/shared/application/backup-exclusion";

import { openLibrary } from "./open-library";

const failure = (promise: Promise<unknown>) => promise.then(() => "no error", String);

function fakes() {
  const calls: string[] = [];
  const failAt = new Set<string>();
  const backup: BackupExclusion = {
    exclude: async (folder) => {
      calls.push(`exclude ${folder}`);
      if (failAt.has(folder)) throw new Error(`The system did not exclude ${folder}.`);
    },
    isExcluded: async () => true,
  };
  return {
    calls,
    failAt,
    deps: {
      cleanUp: async () => {
        calls.push("clean up");
      },
      folders: ["SQLite", "pages"],
      backup,
      open: async () => {
        calls.push("open");
        return "library";
      },
    },
  };
}

describe("openLibrary", () => {
  test("cleans up, excludes each folder from the backup, then opens the database", async () => {
    const { deps, calls } = fakes();

    expect(await openLibrary(deps)).toBe("library");
    expect(calls).toEqual(["clean up", "exclude SQLite", "exclude pages", "open"]);
  });

  test("does not open the database before a slow clean-up ends", async () => {
    const { deps, calls } = fakes();
    let endCleanUp: (() => void) | undefined;
    const slowCleanUp = new Promise<void>((resolve) => {
      endCleanUp = resolve;
    });

    const opening = openLibrary({
      ...deps,
      cleanUp: async () => {
        calls.push("clean up starts");
        await slowCleanUp;
        calls.push("clean up ends");
      },
    });
    // Let all other pending work run while the clean-up waits.
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(calls).toEqual(["clean up starts"]);

    endCleanUp?.();
    await opening;
    expect(calls).toEqual([
      "clean up starts",
      "clean up ends",
      "exclude SQLite",
      "exclude pages",
      "open",
    ]);
  });

  test("does not open the database when the backup exclusion of a folder fails", async () => {
    const { deps, calls, failAt } = fakes();
    failAt.add("pages");

    expect(await failure(openLibrary(deps))).toBe("Error: The system did not exclude pages.");
    expect(calls).not.toContain("open");
  });

  test("does not open the database when the clean-up fails", async () => {
    const { deps, calls } = fakes();

    const error = await failure(
      openLibrary({
        ...deps,
        cleanUp: async () => {
          throw new Error("The clean-up failed.");
        },
      }),
    );

    expect(error).toBe("Error: The clean-up failed.");
    expect(calls).toEqual([]);
  });
});
