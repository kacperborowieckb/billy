import { Option } from "effect";
import { describe, expect, it } from "vitest";

import { reachedLimitOf } from "../../src/background-job/job-limits.ts";

const allowance = {
  jobCostCapUsd: 0.5,
  jobMaxJobTurns: 30,
  jobTimeLimitMillis: 60_000,
};

const fromStart = { costUsd: 0, jobTurns: 0, workMillis: 0 };

const under = { costUsd: 0.49, jobTurns: 29, workMillis: 59_999 };

describe("job limits", () => {
  it("reaches no limit under each allowance", () => {
    expect(reachedLimitOf(fromStart, under, allowance)).toEqual(Option.none());
  });

  it("reaches the cost cap, the step limit, and the time limit each on its own", () => {
    expect(
      reachedLimitOf(fromStart, { ...under, costUsd: 0.5 }, allowance)
    ).toEqual(Option.some("cost"));
    expect(
      reachedLimitOf(fromStart, { ...under, jobTurns: 30 }, allowance)
    ).toEqual(Option.some("job_turns"));
    expect(
      reachedLimitOf(fromStart, { ...under, workMillis: 60_000 }, allowance)
    ).toEqual(Option.some("time"));
  });

  it("gives one more allowance of the same size from the use at Keep going, also after a Job Turn that went past the cap", () => {
    const keptGoingAt = { costUsd: 1.7, jobTurns: 31, workMillis: 61_000 };
    expect(
      reachedLimitOf(
        keptGoingAt,
        { costUsd: 2.19, jobTurns: 60, workMillis: 120_999 },
        allowance
      )
    ).toEqual(Option.none());
    expect(
      reachedLimitOf(
        keptGoingAt,
        { costUsd: 2.2, jobTurns: 60, workMillis: 120_999 },
        allowance
      )
    ).toEqual(Option.some("cost"));
  });
});
