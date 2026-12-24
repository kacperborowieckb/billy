import { mkdirSync, writeFileSync } from "node:fs";
import nodePath from "node:path";

import { DateTime, Effect } from "effect";

import { repositoryRoot } from "../workspace.ts";
import type { CodeVersion } from "./code-version.ts";
import { runPassed } from "./run-eval.ts";
import type { CaseResult } from "./run-eval.ts";

export const runLogDirectory = nodePath.join(
  repositoryRoot,
  ".scratch",
  "eval"
);

export const renderRunLog = (
  results: readonly CaseResult[],
  { commit, uncommittedChanges }: CodeVersion
) =>
  results
    .flatMap((result) =>
      result.runs.map((run) =>
        JSON.stringify({
          commit,
          uncommittedChanges,
          case: result.name,
          run: run.run,
          passed: runPassed(run),
          failedChecks: run.outcomes.filter((outcome) => !outcome.passed),
          usage: run.usage,
          owners: run.record,
        })
      )
    )
    .map((line) => `${line}\n`)
    .join("");

const runLogFileName = (startedAt: DateTime.Utc) =>
  `${DateTime.formatIso(startedAt).replaceAll(":", "-")}.jsonl`;

const reasonOf = (cause: unknown) =>
  cause instanceof Error ? cause.message : String(cause);

export const writeRunLog = ({
  results,
  codeVersion,
  startedAt,
  directory = runLogDirectory,
}: {
  readonly results: readonly CaseResult[];
  readonly codeVersion: CodeVersion;
  readonly startedAt: DateTime.Utc;
  readonly directory?: string;
}) =>
  Effect.try({
    try: () => {
      mkdirSync(directory, { recursive: true });
      const path = nodePath.join(directory, runLogFileName(startedAt));
      writeFileSync(path, renderRunLog(results, codeVersion));
      return path;
    },
    catch: reasonOf,
  }).pipe(
    Effect.match({
      onSuccess: (path) =>
        `Run log (replies, tool calls, memory, and Usage of each run): ${path}`,
      onFailure: (reason) => `Run log not written: ${reason}`,
    })
  );
