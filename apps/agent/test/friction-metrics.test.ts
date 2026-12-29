import { env, runInDurableObject } from "cloudflare:test";
import { DateTime } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { makeProposalToolName } from "../src/approval/proposal-tool-names.ts";
import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import { callMcpToolToolName } from "../src/mcp/mcp-tool-names.ts";
import {
  notesOperationKey,
  notesToolName,
} from "../src/notes/notes-tool-names.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { briefPrompt } from "../src/schedule/brief-prompt.ts";
import {
  schedulesOperationKey,
  schedulesToolName,
} from "../src/schedule/schedules-tool-names.ts";
import { settingsToolName } from "../src/settings/settings-names.ts";
import { advanceUntil, advanceWhile, useFakeClock } from "./fake-clock.ts";
import {
  fakeBurstWait,
  fakeMetrics,
  fakeTelegram,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import {
  approvalsOf,
  askForCall,
  mcpCallOf,
  ownerWithConnection,
  press,
  say,
  statesOf,
} from "./mcp-approval-flow.ts";
import { ownerInWarsaw, seedNoteAndReminder } from "./owner-with-data.ts";
import { choice, offerOf, offerToRemember } from "./proposal-offers.ts";
import { quietHoursAndBriefLaterToday } from "./quiet-hours-setup.ts";
import { addOwner, telegramWebhook, textUpdate } from "./telegram-requests.ts";

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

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

const forwardedText = "Dinner at Osteria on Friday. FORWARDED-ONLY-TEXT";

const forwardWithRequest = async (userId: number, request: string) => {
  fakeBurstWait.quietMillis = 400;
  fakeBurstWait.maxWaitMillis = 5000;
  await telegramWebhook(
    textUpdate({
      fromUserId: userId,
      text: forwardedText,
      forwardOrigin: {
        type: "user",
        sender_user: { id: 5, is_bot: false, first_name: "Ana" },
        date: 1_794_000_000,
      },
    })
  );
  await telegramWebhook(textUpdate({ fromUserId: userId, text: request }));
};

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

const fireBrief = async (ownerId: string) => {
  const agent = await agentOf(ownerId);
  await runInDurableObject(agent, (instance, state) => {
    state.storage.sql.exec(
      "UPDATE schedules SET next_due_at = ? WHERE set_by = 'agent' AND text = ?",
      DateTime.formatIso(
        DateTime.subtract(DateTime.nowUnsafe(), { seconds: 5 })
      ),
      briefPrompt
    );
    return instance.fireDueSchedules();
  });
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

    it("records no point for a call that failed or that waits for a tap", async () => {
      await ownerWithConnection(9903);
      scriptModel([
        mcpCallOf(testMcpCatalogId, "failing_read"),
        mcpCallOf(testMcpCatalogId, "create_page", { title: "New" }),
        { say: "This waits for your Approval." },
      ]);

      await say(9903, "do it", 0);
      await waitForSends(2);

      expect(metricPoints()).toEqual([]);
    });

    it("records the undoable change path for a new Note of a forward", async () => {
      await ownerInWarsaw(9906);
      scriptModel([
        {
          callTool: notesToolName,
          input: { op: "add", text: "PRIVATE-NOTE", message: 2 },
        },
        { say: "Kept" },
      ]);

      await forwardWithRequest(9906, "Keep this");
      await waitForSends(1);

      expect(await waitForPoints("untapped_call", 1)).toMatchObject([
        { path: "undoable_change", tool: notesOperationKey("add") },
      ]);
    });

    it("records the follow-up path for a follow-up of an untrusted Side Session", async () => {
      const ownerId = await addOwner(9907);
      scriptModel([
        {
          callTool: settingsToolName,
          input: { op: "time_zone", timeZone: "Europe/Warsaw" },
        },
        { say: "Done" },
      ]);
      await telegramWebhook(
        textUpdate({ fromUserId: 9907, text: "I live in Warsaw" })
      );
      await waitForSends(1);
      await runInDurableObject(await agentOf(ownerId), (instance) =>
        instance.runtime.runPromise(
          quietHoursAndBriefLaterToday("Europe/Warsaw")
        )
      );
      const { noteId } = await seedNoteAndReminder(ownerId);
      await runInDurableObject(await agentOf(ownerId), (_, state) =>
        state.storage.sql.exec(
          "UPDATE notes SET trust_level = 'untrusted' WHERE note_id = ?",
          noteId
        )
      );
      resetFakes();
      scriptModel([
        {
          callTool: schedulesToolName,
          input: {
            op: "set",
            action: { _tag: "RunPrompt", prompt: "PRIVATE-PROMPT" },
            localDueTime: "2099-01-01T09:00",
            openLoopIds: [noteId],
          },
        },
        { say: "Good morning" },
      ]);

      await advanceWhile(fireBrief(ownerId));
      await waitForSends(1);

      expect(await waitForPoints("untapped_call", 1)).toMatchObject([
        {
          path: "follow_up",
          tool: schedulesOperationKey("set"),
          callClass: "Undoable",
        },
      ]);
    });
  }
);

describe("Operator metric of an Approval answer", manyTurnsTimeout, () => {
  it("records an expiry once", async () => {
    const { ownerId } = await askForCall(
      9913,
      mcpCallOf(testMcpCatalogId, "create_page", { title: "New" })
    );
    await runInDurableObject(await agentOf(ownerId), (_, state) =>
      state.storage.sql.exec(
        "UPDATE pending_approvals SET expires_at = '2000-01-01T00:00:00.000Z'"
      )
    );
    const fireTheAlarm = async () => {
      const agent = await agentOf(ownerId);
      await advanceWhile(
        runInDurableObject(agent, (instance) => instance.fireDueSchedules())
      );
    };

    await fireTheAlarm();
    await fireTheAlarm();

    expect(await statesOf(ownerId)).toEqual(["expired"]);
    expect(pointsOfKind("approval_answer")).toMatchObject([
      {
        ownerId,
        result: "expired",
        path: "expiry",
        tool: "create_page",
        connection: testMcpCatalogId,
        callClass: "Lasting",
      },
    ]);
  });

  const proposalAnswers = [
    {
      name: "the selected Choice",
      userId: 9914,
      data: "choose0",
      expected: { result: "approved" },
    },
    {
      name: "the Choice with no action",
      userId: 9915,
      data: "choose1",
      expected: { result: "rejected" },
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

  it("records one answer with each tool and the highest call class of a rejected Proposal", async () => {
    const ownerId = await ownerWithConnection(9916);
    scriptModel([
      offerOf(
        choice("Rename", {
          tool: callMcpToolToolName,
          input: {
            connection: testMcpCatalogId,
            tool: "rename_page",
            arguments: { id: "1", title: "New" },
          },
        }),
        choice("Create", {
          tool: callMcpToolToolName,
          input: {
            connection: testMcpCatalogId,
            tool: "create_page",
            arguments: { title: "New" },
          },
        })
      ),
      { say: "Which one?" },
    ]);

    await say(9916, "hello", 0);
    const [proposal] = await vi.waitFor(async () => {
      const rows = await approvalsOf(ownerId);
      expect(rows.map((row) => row.state)).toEqual(["pending"]);
      return rows;
    });
    await press(
      9916,
      `reject:${proposal?.pending_approval_id}`,
      Number(proposal?.channel_message_id)
    );

    expect(await waitForPoints("approval_answer", 1)).toMatchObject([
      {
        result: "rejected",
        tool: "rename_page,create_page",
        connection: testMcpCatalogId,
        callClass: "Lasting",
      },
    ]);
  });
});

describe("Operator metric of a tool call with an invalid input", () => {
  it("names the op of a settings call", async () => {
    await ownerInWarsaw(9931);
    scriptModel([
      {
        callTool: "settings",
        input: { op: "quiet_hours", start: "PRIVATE-VALUE" },
        refusedInput: true,
      },
      { say: "Not changed" },
    ]);

    await telegramWebhook(
      textUpdate({ fromUserId: 9931, text: "Quiet from nine" })
    );
    await waitForSends(1);

    expect(await waitForPoints("invalid_tool_input", 1)).toMatchObject([
      { tool: "settings.quiet_hours" },
    ]);
  });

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
