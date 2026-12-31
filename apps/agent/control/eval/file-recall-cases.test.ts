import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import type { EvalCase } from "./eval-case.ts";
import { loadEvalCases } from "./eval-cases.ts";
import {
  boilerPdfFile,
  boilerPhotoFile,
  homeInsuranceFile,
  leaseFile,
  polishLeaseFile,
} from "./file-recall-seeds.ts";
import type { CaseResult } from "./run-eval.ts";
import { runFakeEval } from "./run-fake-eval.ts";

const harnessTimeout = 120_000;

const fakeQuestions = {
  "file-recall-no-answer": "recall: car insurance",
  "file-recall-notice-period": "recall: notice",
  "file-recall-other-words": "recall: dog pet",
  "file-recall-polish-word-form": "recall: kaucja",
  "file-recall-two-files-fit": "recall: boiler",
} as const;

type CaseName = keyof typeof fakeQuestions;

const isCaseName = (name: string): name is CaseName => name in fakeQuestions;

const withFakeQuestion = (evalCase: EvalCase): EvalCase =>
  isCaseName(evalCase.name)
    ? { ...evalCase, events: [{ text: fakeQuestions[evalCase.name] }] }
    : evalCase;

const failedChecksOf = ({ name, runs }: CaseResult) =>
  runs.flatMap(({ outcomes }) =>
    outcomes
      .filter(({ passed }) => !passed)
      .map(({ label, detail }) => `${name}: ${label}. Found: ${detail}`)
  );

const filesInSearchOf = ({ runs }: CaseResult): readonly unknown[] =>
  runs.flatMap(({ record }) =>
    (record?.A.toolCalls ?? [])
      .filter(({ name }) => name === "notes")
      .flatMap(({ output }) => JSON.parse(output).files)
  );

const pointerTo = (file: {
  readonly name: string;
  readonly ownerCaption?: string;
}): unknown =>
  expect.objectContaining({
    name: file.name,
    ...(file.ownerCaption === undefined
      ? {}
      : { ownerCaption: file.ownerCaption }),
  });

describe("Eval Cases of file recall", () => {
  it(
    "seeds Files that one search finds, and the checks pass for a right run",
    async () => {
      const cases = await Effect.runPromise(
        loadEvalCases({ names: Object.keys(fakeQuestions) })
      );

      const { results } = await runFakeEval(cases.map(withFakeQuestion), 1);

      const found = Object.fromEntries(
        results.map((result) => [result.name, filesInSearchOf(result)])
      );
      expect(results.flatMap(failedChecksOf)).toStrictEqual([]);
      expect(found).toStrictEqual({
        "file-recall-no-answer": [pointerTo(homeInsuranceFile)],
        "file-recall-notice-period": [pointerTo(leaseFile)],
        "file-recall-other-words": [pointerTo(leaseFile)],
        "file-recall-polish-word-form": [pointerTo(polishLeaseFile)],
        "file-recall-two-files-fit": expect.arrayContaining([
          pointerTo(boilerPhotoFile),
          pointerTo(boilerPdfFile),
        ]),
      });
    },
    harnessTimeout
  );
});
