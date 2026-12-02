import { env, runInDurableObject } from "cloudflare:test";
import { DateTime } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { makeProposalToolName } from "../src/approval/proposal-tool-names.ts";
import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import { callMcpToolToolName } from "../src/mcp/mcp-tool-names.ts";
import { captureNoteToolName } from "../src/notes/capture-note-tool.ts";
import { searchNotesToolName } from "../src/notes/search-notes-tool.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { setTimeZoneToolName } from "../src/preferences/set-time-zone-tool.ts";
import { briefPrompt } from "../src/schedule/brief-prompt.ts";
import { setScheduleToolName } from "../src/schedule/set-schedule-tool.ts";
import { advanceUntil, advanceWhile, useFakeClock } from "./fake-clock.ts";
import {
  fakeBurstWait,
  fakeMetrics,
  fakeTelegram,
  resetFakes,
  scriptModel,
  scriptReviewer,
} from "./fakes.ts";
import {
  approvalsOf,
  askForCall,
  mcpCallOf,
  ownerWithConnection,
  press,
  pressApprove,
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
    const [kind, result, path, tool, eventId, connection, riskClass] = blobs;
    return {
      ownerId: indexes?.[0],
      kind,
      result,
      path,
      tool,
      eventId,
      connection,
      riskClass,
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
  callTool: setScheduleToolName,
  input: {
    action: { _tag: "RunPrompt", prompt: "PRIVATE-REMINDER-TEXT" },
    localDueTime: "2099-11-26T09:00",
    ownerAskedForSchedule: true,
  },
};

const searchCall = {
  callTool: searchNotesToolName,
  input: { query: "PRIVATE-QUERY" },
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
    it("records the Risk Class path for each call of an owner Turn, with no argument and no result", async () => {
      const ownerId = await ownerInWarsaw(9901);
      scriptModel([searchCall, scheduledTaskCall, { say: "PRIVATE-REPLY" }]);

      await telegramWebhook(
        textUpdate({ fromUserId: 9901, text: "PRIVATE-OWNER-TEXT" })
      );
      await waitForSends(1);

      const points = await waitForPoints("untapped_call", 2);
      expect(points).toEqual(
        [
          { tool: searchNotesToolName, riskClass: "read" },
          { tool: setScheduleToolName, riskClass: "change" },
        ].map(({ tool, riskClass }) => ({
          ownerId,
          kind: "untapped_call",
          result: "ran",
          path: "risk_class",
          tool,
          riskClass,
          connection: "",
          eventId: points[0]?.eventId,
        }))
      );
      expect(JSON.stringify(fakeMetrics.frictionDataPoints)).not.toContain(
        "PRIVATE"
      );
    });

    it("names the Connection and the MCP tool of a service call", async () => {
      await ownerWithConnection(9902);
      scriptModel([
        mcpCallOf(testMcpCatalogId, "rename_page", {
          id: "PRIVATE-ID",
          title: "PRIVATE-TITLE",
        }),
        { say: "Renamed" },
      ]);

      await say(9902, "rename it", 0);

      expect(await waitForPoints("untapped_call", 1)).toMatchObject([
        {
          path: "risk_class",
          tool: "rename_page",
          connection: testMcpCatalogId,
          riskClass: "change",
        },
      ]);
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

    it("records the Auto-review path for a change that the reviewer allows", async () => {
      await ownerInWarsaw(9904);
      scriptModel([scheduledTaskCall, { say: "Reminder set." }]);
      scriptReviewer([{ answer: "allow" }]);

      await forwardWithRequest(9904, "Remind me about this dinner");
      await waitForSends(1);

      expect(await waitForPoints("untapped_call", 1)).toMatchObject([
        { path: "auto_review", tool: setScheduleToolName, riskClass: "change" },
      ]);
    });

    it("records a denied call, and no ran point, for a change that the reviewer refuses", async () => {
      const ownerId = await ownerInWarsaw(9905);
      scriptModel([scheduledTaskCall, { say: "I did not set it." }]);
      scriptReviewer([{ answer: "refuse", reason: "Not asked" }]);

      await forwardWithRequest(9905, "What is this about?");
      await waitForSends(1);

      expect(metricPoints()).toEqual([
        {
          ownerId,
          kind: "denied_call",
          result: "denied",
          path: "review_refused",
          tool: setScheduleToolName,
          riskClass: "change",
          connection: "",
          eventId: metricPoints()[0]?.eventId,
        },
      ]);
      expect(JSON.stringify(fakeMetrics.frictionDataPoints)).not.toContain(
        "PRIVATE"
      );
    });

    it("records the marked untrusted path for a new Note of an untrusted Turn", async () => {
      await ownerInWarsaw(9906);
      scriptModel([
        {
          callTool: captureNoteToolName,
          input: { text: "PRIVATE-NOTE", message: 2 },
        },
        { say: "Kept" },
      ]);

      await forwardWithRequest(9906, "Keep this");
      await waitForSends(1);

      expect(await waitForPoints("untapped_call", 1)).toMatchObject([
        { path: "marked_untrusted", tool: captureNoteToolName },
      ]);
    });

    it("records the code input path for a follow-up of an untrusted Side Session", async () => {
      const ownerId = await addOwner(9907);
      scriptModel([
        { callTool: setTimeZoneToolName, input: { timeZone: "Europe/Warsaw" } },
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
          callTool: setScheduleToolName,
          input: {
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
        { path: "code_input", tool: setScheduleToolName, riskClass: "change" },
      ]);
    });
  }
);

describe("Operator metric of an Approval answer", manyTurnsTimeout, () => {
  it("records an Approve with the Connection, tool, and Risk Class, and no point for the approved run", async () => {
    const { ownerId, approval } = await askForCall(
      9911,
      mcpCallOf(testMcpCatalogId, "create_page", { title: "PRIVATE-TITLE" })
    );
    scriptModel([{ say: "Created." }]);

    await pressApprove(9911, approval);

    await vi.waitFor(async () =>
      expect(await statesOf(ownerId)).toEqual(["executed"])
    );
    await waitForSends(3);
    expect(metricPoints()).toEqual([
      {
        ownerId,
        kind: "approval_answer",
        result: "approved",
        path: "button",
        tool: "create_page",
        connection: testMcpCatalogId,
        riskClass: "needsApproval",
        eventId: expect.any(String),
      },
    ]);
    expect(JSON.stringify(fakeMetrics.frictionDataPoints)).not.toContain(
      "PRIVATE"
    );
  });

  it("records a Reject once, also after a second press", async () => {
    const { ownerId, approval } = await askForCall(
      9912,
      mcpCallOf(testMcpCatalogId, "create_page", { title: "New" })
    );
    const reject = () =>
      press(
        9912,
        `reject:${approval.pending_approval_id}`,
        Number(approval.channel_message_id)
      );

    await reject();
    await waitForPoints("approval_answer", 1);
    await reject();
    await vi.waitFor(() => expect(fakeTelegram.pressAnswers).toHaveLength(2));

    expect(await statesOf(ownerId)).toEqual(["rejected"]);
    expect(pointsOfKind("approval_answer")).toMatchObject([
      { result: "rejected", path: "button", riskClass: "needsApproval" },
    ]);
  });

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
        riskClass: "needsApproval",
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
          riskClass: "change",
        },
      ]);
    }
  );

  it("records one answer with each tool and the highest Risk Class of a rejected Proposal", async () => {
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
        riskClass: "needsApproval",
      },
    ]);
  });
});
