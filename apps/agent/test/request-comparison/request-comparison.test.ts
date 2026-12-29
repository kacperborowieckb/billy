import { beforeEach, describe, expect, it } from "vitest";

import { labMapOf } from "../../src/lab/lab-map.ts";
import { modelTasks } from "../../src/personal-agent/storage-values.ts";
import { useFakeClock } from "../fake-clock.ts";
import { comparisonWithMap, mapStateOfTests } from "./compared-map.ts";
import { knownGaps, tasksOutsideBilly } from "./known-gaps.ts";
import {
  runsAtRealTime,
  runsInFakeTime,
  startsClean,
  startsMorningClean,
} from "./model-task-runs.ts";
import {
  comparedRequestsOf,
  coverageProblemsOf,
  coverageReportOf,
} from "./request-comparison.ts";
import type { ComparedRequest, SentRequest } from "./request-comparison.ts";
import { requestsSentDuring } from "./sent-requests.ts";
import { storedRequestsOf } from "./stored-requests.ts";

const slow = { timeout: 60_000 };

const compared: ComparedRequest[] = [];

const sentRequests: SentRequest[] = [];

const comparesRun = async (runsForOwner: () => Promise<string>) => {
  const { result: ownerId, sent } = await requestsSentDuring(runsForOwner);
  expect(sent).not.toEqual([]);
  sentRequests.push(...sent);
  compared.push(...comparedRequestsOf(sent, await storedRequestsOf(ownerId)));
};

describe("The sent requests and the stored ones", slow, () => {
  describe("at real time", () => {
    beforeEach(startsClean);

    it.each(runsAtRealTime.map((run, index) => ({ ...run, index })))(
      "are compared for $name",
      ({ runForOwner, index }) =>
        comparesRun(() => runForOwner(1_334_001 + index))
    );
  });

  describe("in fake time", () => {
    useFakeClock();
    beforeEach(startsMorningClean);

    it.each(runsInFakeTime.map((run, index) => ({ ...run, index })))(
      "are compared for $name",
      ({ runForOwner, index }) =>
        comparesRun(() => runForOwner(1_334_101 + index))
    );
  });

  it("are equal for each Model Task, or have a known gap", () => {
    const coverage = {
      tasks: modelTasks,
      compared,
      knownGaps,
      tasksOutsideBilly,
    };
    console.info(coverageReportOf(coverage));

    expect(coverageProblemsOf(coverage)).toEqual([]);
  });

  it("have the system text and the tools of the Map of Billy Lab", async () => {
    const tasks = await labMapOf(await mapStateOfTests());
    const tasksOfBilly = tasks.filter(
      ({ outsideBilly }) => outsideBilly === null
    );

    expect(new Set(sentRequests.map(({ task }) => task))).toEqual(
      new Set(tasksOfBilly.map(({ task }) => task))
    );
    const { sentButNotInMap, equalKinds, kindsNotSent } =
      await comparisonWithMap(tasks, sentRequests);
    console.info(
      `Kinds of the Map equal to a sent request: ${equalKinds.join(", ")}\nKinds that no run here sent: ${kindsNotSent.join(", ")}`
    );
    expect(sentButNotInMap).toEqual([]);
  });
});
