import { existsSync } from "node:fs";

import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { withWorkDirectory } from "./work-directory.ts";

describe("a work directory", () => {
  it("exists while the work runs and is removed when it ends", async () => {
    const seen = await Effect.runPromise(
      withWorkDirectory("work-directory-test-", (workDirectory) =>
        Effect.succeed({ workDirectory, existed: existsSync(workDirectory) })
      )
    );

    expect(seen.existed).toBe(true);
    expect(existsSync(seen.workDirectory)).toBe(false);
  });

  it("is removed when the work fails", async () => {
    let workDirectoryOfFailedWork = "";

    await expect(
      Effect.runPromise(
        withWorkDirectory("work-directory-test-", (workDirectory) => {
          workDirectoryOfFailedWork = workDirectory;
          return Effect.fail(new Error("a wrangler step failed"));
        })
      )
    ).rejects.toThrow("a wrangler step failed");

    expect(workDirectoryOfFailedWork).not.toBe("");
    expect(existsSync(workDirectoryOfFailedWork)).toBe(false);
  });
});
