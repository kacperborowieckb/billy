import { beforeEach, describe, expect, it } from "vitest";

import { modelTasks } from "../../src/personal-agent/storage-values.ts";
import { useFakeClock } from "../fake-clock.ts";
import { resetFakes } from "../fakes.ts";
import { execute, waitForReplies } from "../forget-test-agent.ts";
import { addOwner, telegramWebhook, textUpdate } from "../telegram-requests.ts";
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
import type { ComparedRequest } from "./request-comparison.ts";
import { requestsSentDuring } from "./sent-requests.ts";
import { storedRequestsOf } from "./stored-requests.ts";

const slow = { timeout: 60_000 };

const compared: ComparedRequest[] = [];

const comparesRun = async (runsForOwner: () => Promise<string>) => {
  const { result: ownerId, sent } = await requestsSentDuring(runsForOwner);
  expect(sent).not.toEqual([]);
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
});

const oneByteOfPart = (kind: string) =>
  `UPDATE trace_request_parts SET content = replace(content, 'a', 'b') WHERE kind = '${kind}'`;

describe("A changed byte in a stored part", slow, () => {
  beforeEach(resetFakes);

  it.each([
    { part: "system", changes: [oneByteOfPart("system")], userId: 1_334_201 },
    {
      part: "tool_definitions",
      changes: [oneByteOfPart("tool_definitions")],
      userId: 1_334_202,
    },
    {
      part: "owner_context",
      changes: [oneByteOfPart("owner_context")],
      userId: 1_334_203,
    },
    {
      part: "conversation_rows",
      changes: [
        "UPDATE conversation_messages SET message = replace(message, 'First words', 'First wordz')",
      ],
      userId: 1_334_204,
    },
    {
      part: "tail",
      changes: [
        "DROP TRIGGER turn_traces_no_update",
        "UPDATE turn_traces SET record = replace(record, 'Second words', 'Second wordz')",
      ],
      userId: 1_334_205,
    },
  ])(
    "of the kind $part is a reported problem",
    async ({ part, changes, userId }) => {
      const ownerId = await addOwner(userId);
      await telegramWebhook(
        textUpdate({ fromUserId: userId, text: "First words" })
      );
      await waitForReplies(1);
      const { sent } = await requestsSentDuring(async () => {
        await telegramWebhook(
          textUpdate({ fromUserId: userId, text: "Second words" })
        );
        await waitForReplies(2);
      });
      const before = comparedRequestsOf(sent, await storedRequestsOf(ownerId));
      expect(before).toMatchObject([{ isEqual: true }]);

      await execute(ownerId, changes);

      const after = comparedRequestsOf(sent, await storedRequestsOf(ownerId));
      expect(after).toMatchObject([{ isEqual: false }]);
      expect(after[0]?.differences).toContain(`${part} changed`);
      expect(
        coverageProblemsOf({ tasks: ["reply"], compared: after, knownGaps: [] })
      ).toHaveLength(1);
    }
  );
});
