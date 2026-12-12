import { mkdirSync, writeFileSync } from "node:fs";
import nodePath from "node:path";

import { Effect } from "effect";

import { agentRoot } from "../workspace.ts";
import { runPassed } from "./run-eval.ts";
import type { CaseResult } from "./run-eval.ts";

export const runLogDirectory = nodePath.join(
  agentRoot,
  "..",
  "..",
  ".scratch",
  "eval"
);

export const renderRunLog = (results: readonly CaseResult[]) =>
  results
    .flatMap((result) =>
      result.runs.map((run) =>
        JSON.stringify({
          case: result.name,
          run: run.run,
          passed: runPassed(run),
          failedChecks: run.outcomes.filter((outcome) => !outcome.passed),
          owners: run.record,
        })
      )
    )
    .map((line) => `${line}\n`)
    .join("");

const runLogFileName = (startedAt: Date) =>
  `${startedAt.toISOString().replaceAll(":", "-")}.jsonl`;

export const writeRunLog = (
  results: readonly CaseResult[],
  startedAt: Date,
  directory = runLogDirectory
) =>
  Effect.try(() => {
    mkdirSync(directory, { recursive: true });
    const path = nodePath.join(directory, runLogFileName(startedAt));
    writeFileSync(path, renderRunLog(results));
    return path;
  }).pipe(
    Effect.match({
      onSuccess: (path) =>
        `Run log (replies and tool calls of each run): ${path}`,
      onFailure: (failure) => `Run log not written: ${String(failure.cause)}`,
    })
  );
