import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import nodePath from "node:path";

import { Effect } from "effect";

const makeWorkDirectory = (prefix: string) =>
  Effect.sync(() => mkdtempSync(nodePath.join(tmpdir(), prefix)));

const removeWorkDirectory = (workDirectory: string) =>
  Effect.sync(() => rmSync(workDirectory, { recursive: true, force: true }));

export const scopedWorkDirectory = (prefix: string) =>
  Effect.acquireRelease(makeWorkDirectory(prefix), removeWorkDirectory);

export const withWorkDirectory = <A, E, R>(
  prefix: string,
  use: (workDirectory: string) => Effect.Effect<A, E, R>
) =>
  Effect.acquireUseRelease(makeWorkDirectory(prefix), use, removeWorkDirectory);
