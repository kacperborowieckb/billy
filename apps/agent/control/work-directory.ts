import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import nodePath from "node:path";

import { Effect } from "effect";

export const withWorkDirectory = <A, E, R>(
  prefix: string,
  use: (workDirectory: string) => Effect.Effect<A, E, R>
) =>
  Effect.acquireUseRelease(
    Effect.sync(() => mkdtempSync(nodePath.join(tmpdir(), prefix))),
    use,
    (workDirectory) =>
      Effect.sync(() => rmSync(workDirectory, { recursive: true, force: true }))
  );
