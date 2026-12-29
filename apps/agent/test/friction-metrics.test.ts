import { beforeEach, describe, expect, it, vi } from "vitest";

import { makeProposalToolName } from "../src/approval/proposal-tool-names.ts";
import {
  notesOperationKey,
  notesToolName,
} from "../src/notes/notes-tool-names.ts";
import {
  schedulesOperationKey,
  schedulesToolName,
} from "../src/schedule/schedules-tool-names.ts";
import { advanceUntil, useFakeClock } from "./fake-clock.ts";
import { fakeMetrics, fakeTelegram, resetFakes, scriptModel } from "./fakes.ts";
import { approvalsOf, press, say } from "./mcp-approval-flow.ts";
import { ownerInWarsaw } from "./owner-with-data.ts";
import { choice, offerOf, offerToRemember } from "./proposal-offers.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";

const metricPoints = () =>
  fakeMetrics.frictionDataPoints.map(({ indexes, blobs = [] }) => {
    const [kind, result, path, tool, eventId, connection, callClass] = blobs;
    return {
      ownerId: indexes?.[0],
      kind,
      result,
      path,
      tool,
      eventId,
      connection,
      callClass,
    };
  });

const pointsOfKind = (kind: string) =>
  metricPoints().filter((point) => point.kind === kind);

const waitForPoints = (kind: string, count: number) =>
  advanceUntil(() => {
    expect(pointsOfKind(kind)).toHaveLength(count);
    return pointsOfKind(kind);
  });

const waitForSends = (count: number) =>
  advanceUntil(() => expect(fakeTelegram.sent).toHaveLength(count));

const scheduledTaskCall = {
  callTool: schedulesToolName,
  input: {
    op: "set",
    action: { _tag: "RunPrompt", prompt: "PRIVATE-REMINDER-TEXT" },
    localDueTime: "2099-11-26T09:00",
    ownerAskedForSchedule: true,
  },
};

const searchCall = {
  callTool: notesToolName,
  input: { op: "search", query: "PRIVATE-QUERY" },
};

useFakeClock();

beforeEach(() => {
  resetFakes();
});

const manyTurnsTimeout = { timeout: 30_000 };

describe(
  "Operator metric of a call that ran with no tap",
  manyTurnsTimeout,
  () => {
    it("records the call class path for each call of an owner Turn, with no argument and no result", async () => {
      const ownerId = await ownerInWarsaw(9901);
      scriptModel([searchCall, scheduledTaskCall, { say: "PRIVATE-REPLY" }]);

      await telegramWebhook(
        textUpdate({
          fromUserId: 9901,
          text: "PRIVATE-OWNER-TEXT PRIVATE-REMINDER-TEXT",
        })
      );
      await waitForSends(1);

      const points = await waitForPoints("untapped_call", 2);
      expect(points).toEqual(
        [
          {
            tool: notesOperationKey("search"),
            callClass: "Read",
            path: "call_class",
          },
          {
            tool: schedulesOperationKey("set"),
            callClass: "Undoable",
            path: "undoable_change",
          },
        ].map(({ tool, callClass, path }) => ({
          ownerId,
          kind: "untapped_call",
          result: "ran",
          path,
          tool,
          callClass,
          connection: "",
          eventId: points[0]?.eventId,
        }))
      );
      expect(JSON.stringify(fakeMetrics.frictionDataPoints)).not.toContain(
        "PRIVATE"
      );
    });
  }
);

describe("Operator metric of an Approval answer", manyTurnsTimeout, () => {
  const proposalAnswers = [
    {
      name: "the selected Choice",
      userId: 9914,
      data: "choose0",
      expected: { result: "approved" },
    },
  ] as const;

  it.each(proposalAnswers)(
    "records one answer of a Proposal for $name",
    async ({ userId, data, expected }) => {
      const ownerId = await ownerInWarsaw(userId);
      const offer = offerOf(
        ...offerToRemember("Likes tea").input.choices,
        choice("Not now")
      );
      expect(offer.callTool).toBe(makeProposalToolName);
      scriptModel([offer, { say: "Shall I remember it?" }, { say: "Done." }]);

      await say(userId, "hello", 0);
      const [proposal] = await vi.waitFor(async () => {
        const rows = await approvalsOf(ownerId);
        expect(rows.map((row) => row.state)).toEqual(["pending"]);
        return rows;
      });
      await press(
        userId,
        `${data}:${proposal?.pending_approval_id}`,
        Number(proposal?.channel_message_id)
      );

      expect(await waitForPoints("approval_answer", 1)).toMatchObject([
        {
          ...expected,
          path: "button",
          tool: "update_profile",
          connection: "",
          callClass: "Undoable",
        },
      ]);
    }
  );
});

describe("Operator metric of a tool call with an invalid input", () => {
  it("counts the call with its tool name and no value", async () => {
    const ownerId = await ownerInWarsaw(9930);
    scriptModel([
      {
        callTool: notesToolName,
        input: { op: "add", note: "PRIVATE-VALUE timed out" },
        refusedInput: true,
      },
      { callTool: notesToolName, input: { op: "add", text: "PRIVATE-NOTE" } },
      { say: "Kept" },
    ]);

    await telegramWebhook(
      textUpdate({ fromUserId: 9930, text: "PRIVATE-NOTE" })
    );
    await waitForSends(1);

    const points = await waitForPoints("invalid_tool_input", 1);
    expect(points).toEqual([
      {
        ownerId,
        kind: "invalid_tool_input",
        result: "refused",
        path: "",
        tool: notesOperationKey("add"),
        eventId: expect.any(String),
        connection: "",
        callClass: "",
      },
    ]);
    expect(JSON.stringify(fakeMetrics.frictionDataPoints)).not.toContain(
      "PRIVATE"
    );
  });
});
