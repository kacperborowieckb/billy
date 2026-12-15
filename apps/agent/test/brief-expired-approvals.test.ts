import { runInDurableObject } from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { beforeEach, describe, expect, it } from "vitest";

import { textResult } from "../control/fake-mcp-options.ts";
import { Journal } from "../src/journal/journal.ts";
import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import { storeDueScheduleEvents } from "../src/personal-agent/due-schedule-events.ts";
import { expiredApprovalsRule } from "../src/personal-agent/expired-approvals-section.ts";
import { Inbox } from "../src/personal-agent/inbox.ts";
import { ProactiveMessages } from "../src/proactive/proactive-messages.ts";
import { updateProfileToolName } from "../src/profile/update-profile-tool.ts";
import { briefPrompt } from "../src/schedule/brief-prompt.ts";
import { Schedules } from "../src/schedule/schedules.ts";
import { setScheduleToolName } from "../src/schedule/set-schedule-tool.ts";
import { settingsToolName } from "../src/settings/settings-names.ts";
import { localTimeOf } from "../src/time/local-time.ts";
import { advanceUntil, passTime, useFakeClock } from "./fake-clock.ts";
import {
  fakeLastingTools,
  failModel,
  fakeMcpServer,
  fakeModel,
  fakeTelegram,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import {
  agentOf,
  mcpCallOf,
  ownerWithConnection,
  say,
  waitForSentAfter,
} from "./mcp-approval-flow.ts";
import { offerToRemember } from "./proposal-offers.ts";
import { quietHoursAndBriefLaterToday } from "./quiet-hours-setup.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";
import {
  scheduledTaskRequest,
  seedUntrustedHistory,
} from "./untrusted-history.ts";

interface ApprovalRow extends Record<string, SqlStorageValue> {
  pending_approval_id: string;
  kind: string;
  tool_name: string | null;
  trust_level: string;
  state: string;
  expires_at: string;
}

const timeZone = "Europe/Warsaw";

const briefReply = "Good morning. The archive of the page expired.";

const archivePage = mcpCallOf(testMcpCatalogId, "archive_page", { id: "1" });

const askingServer = {
  resultType: "input_required",
  requestState: "state-1",
  inputRequests: {
    confirm: {
      method: "elicitation/create",
      params: {
        mode: "form",
        message: "Delete it?",
        requestedSchema: {
          type: "object",
          properties: {
            approval_choice: {
              type: "string",
              enum: ["ALLOW_ONCE", "DENY_ONCE"],
              enumNames: ["Allow once", "Deny"],
            },
          },
        },
      },
    },
  },
};

const sqlIn = async <Row extends Record<string, SqlStorageValue>>(
  ownerId: string,
  query: string,
  ...bindings: SqlStorageValue[]
) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql.exec<Row>(query, ...bindings).toArray()
  );

const approvalsOf = (ownerId: string) =>
  sqlIn<ApprovalRow>(
    ownerId,
    "SELECT * FROM pending_approvals ORDER BY position"
  );

const ownerWithBrief = async (telegramUserId: number) => {
  const ownerId = await ownerWithConnection(telegramUserId);
  scriptModel([
    { callTool: settingsToolName, input: { op: "time_zone", timeZone } },
    { say: "Done" },
  ]);
  await say(telegramUserId, "I live in Warsaw", 0);
  await runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(quietHoursAndBriefLaterToday(timeZone))
  );
  return ownerId;
};

interface AskedOwner {
  readonly ownerId: string;
  readonly telegramUserId: number;
}

const askInTurn = async (
  { ownerId, telegramUserId }: AskedOwner,
  call: Parameters<typeof scriptModel>[0][number],
  afterUntrustedHistory = false
) => {
  const before = await approvalsOf(ownerId);
  const sentBefore = fakeTelegram.sent.length;
  scriptModel([call, { say: "This waits for your tap." }]);
  if (afterUntrustedHistory) {
    await seedUntrustedHistory(ownerId);
  }
  await telegramWebhook(
    textUpdate({
      fromUserId: telegramUserId,
      text: afterUntrustedHistory ? scheduledTaskRequest : "do it",
    })
  );
  await advanceUntil(async () => {
    expect(fakeTelegram.sent.length).toBeGreaterThan(sentBefore);
    const rows = await approvalsOf(ownerId);
    expect(rows.filter((row) => row.state === "pending")).toHaveLength(
      before.filter((row) => row.state === "pending").length + 1
    );
  });
  const rows = await approvalsOf(ownerId);
  return rows.at(-1) as ApprovalRow;
};

const expireNow = async (
  ownerId: string,
  ...approvals: readonly ApprovalRow[]
) => {
  await passTime(1000);
  const now = DateTime.formatIso(DateTime.nowUnsafe());
  await Promise.all(
    approvals.map((approval) =>
      sqlIn(
        ownerId,
        "UPDATE pending_approvals SET expires_at = ? WHERE pending_approval_id = ?",
        now,
        approval.pending_approval_id
      )
    )
  );
  await passTime(1000);
  return now;
};

const makeBriefDue = async (ownerId: string) => {
  await passTime(1000);
  await sqlIn(
    ownerId,
    "UPDATE schedules SET next_due_at = ? WHERE text = ?",
    DateTime.formatIso(DateTime.subtract(DateTime.nowUnsafe(), { seconds: 1 })),
    briefPrompt
  );
};

const startBriefSendWithNoAnswer = Effect.gen(function* unansweredSend() {
  const inbox = yield* Inbox;
  const journal = yield* Journal;
  const proactiveMessages = yield* ProactiveMessages;
  yield* storeDueScheduleEvents;
  const [event] = yield* inbox.pending;
  const eventId = event?.eventId ?? "";
  yield* proactiveMessages.plan(eventId, []);
  yield* journal.append({ _tag: "ReplyPlanned", eventId, text: briefReply });
  yield* journal.append({ _tag: "SendStarted", eventId });
});

const runBlockOfLastCall = () => {
  const message = fakeModel.doGenerateCalls
    .at(-1)
    ?.prompt.findLast((candidate) => candidate.role === "user");
  return message?.role === "user"
    ? message.content
        .flatMap((part) => (part.type === "text" ? [part.text] : []))
        .join("\n")
    : "";
};

const fireBrief = async (ownerId: string, reply: string) => {
  const sentBefore = fakeTelegram.sent.length;
  scriptModel([{ say: reply }]);
  await makeBriefDue(ownerId);
  await runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.fireDueSchedules()
  );
  await waitForSentAfter(sentBefore);
  await advanceUntil(async () => {
    const [newest] = await sqlIn<{ sent_at: string | null }>(
      ownerId,
      "SELECT sent_at FROM proactive_messages ORDER BY planned_at DESC LIMIT 1"
    );
    expect(newest?.sent_at).toEqual(expect.any(String));
  });
  return runBlockOfLastCall();
};

const failBrief = async (ownerId: string, breakIt: () => void) => {
  breakIt();
  await makeBriefDue(ownerId);
  await runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.fireDueSchedules()
  );
  await advanceUntil(async () => {
    const [pending] = await sqlIn<{ count: number }>(
      ownerId,
      "SELECT count(*) AS count FROM inbox_events WHERE state = 'pending'"
    );
    expect(pending?.count).toBe(0);
  });
};

const lineOf = (approval: ApprovalRow, callText: string, expiresAt: string) =>
  `- ${approval.pending_approval_id}: ${callText}, expired ${localTimeOf(
    DateTime.makeUnsafe(expiresAt),
    DateTime.zoneMakeNamedUnsafe(timeZone)
  )}`;

const entryOf = (approval: ApprovalRow, expiresAt: string) =>
  lineOf(approval, approval.tool_name ?? "", expiresAt);

const proposalEntryOf = (approval: ApprovalRow, expiresAt: string) =>
  lineOf(approval, `your Proposal with ${updateProfileToolName}`, expiresAt);

useFakeClock();

beforeEach(() => {
  resetFakes();
  fakeLastingTools.add("set_schedule").add("change_schedule");
  fakeMcpServer.speakModernEra(true);
});

describe("the Brief after an expired Approval", { timeout: 40_000 }, () => {
  it("lists each unanswered card in one Brief only, also an expired Proposal and a Server Question", async () => {
    const ownerId = await ownerWithBrief(9801);
    const owner = { ownerId, telegramUserId: 9801 };
    const asked = await askInTurn(owner, archivePage);
    const proposal = await askInTurn(owner, offerToRemember("tea"));
    fakeMcpServer.answerWith(() => askingServer);
    const question = await askInTurn(
      owner,
      mcpCallOf(testMcpCatalogId, "search", { query: "lunch" })
    );
    fakeMcpServer.answerWith(() => textResult("found"));
    const untrusted = await askInTurn(
      owner,
      {
        callTool: setScheduleToolName,
        input: {
          action: { _tag: "RunPrompt", prompt: "Call Ana about dinner" },
          localDueTime: "2099-11-26T09:00",
          ownerAskedForSchedule: true,
        },
      },
      true
    );
    expect(
      [asked, proposal, question, untrusted].map((row) => [
        row.kind,
        row.trust_level,
      ])
    ).toEqual([
      ["approval", "owner"],
      ["choice_proposal", "owner"],
      ["server_question", "owner"],
      ["approval", "untrusted"],
    ]);
    const expiresAt = await expireNow(
      ownerId,
      asked,
      proposal,
      question,
      untrusted
    );

    const first = await fireBrief(ownerId, briefReply);

    expect(first).toContain(
      [
        expiredApprovalsRule,
        entryOf(asked, expiresAt),
        proposalEntryOf(proposal, expiresAt),
        entryOf(question, expiresAt),
        entryOf(untrusted, expiresAt),
      ].join("\n")
    );
    expect(first).not.toContain('Set Scheduled Task "Call Ana about dinner"');
    expect(fakeTelegram.sent.at(-1)?.body.text).toBe(briefReply);

    const second = await fireBrief(ownerId, "Good morning.");

    expect(second).not.toContain(expiredApprovalsRule);
    expect(second).not.toContain(`- ${asked.pending_approval_id}`);
    expect(second).not.toContain(`- ${untrusted.pending_approval_id}`);

    const later = await askInTurn(owner, archivePage);
    const laterExpiresAt = await expireNow(ownerId, later);

    const third = await fireBrief(ownerId, "Good morning again.");

    expect(third).toContain(
      `${expiredApprovalsRule}\n${entryOf(later, laterExpiresAt)}`
    );
    expect(third).not.toContain(`- ${asked.pending_approval_id}`);
  });

  it.each([
    {
      failure: "a failed model call",
      telegramUserId: 9802,
      breakIt: () => failModel(10),
    },
    {
      failure: "a refused send",
      telegramUserId: 9805,
      breakIt: () => fakeTelegram.answerWith("refuse"),
    },
  ])(
    "lists the Approval again after a Brief with $failure",
    async ({ telegramUserId, breakIt }) => {
      const ownerId = await ownerWithBrief(telegramUserId);
      await fireBrief(ownerId, "Good morning.");
      const asked = await askInTurn({ ownerId, telegramUserId }, archivePage);
      const expiresAt = await expireNow(ownerId, asked);
      await failBrief(ownerId, breakIt);
      resetFakes();
      fakeLastingTools.add("set_schedule").add("change_schedule");

      const next = await fireBrief(ownerId, briefReply);

      expect(next).toContain(
        `${expiredApprovalsRule}\n${entryOf(asked, expiresAt)}`
      );
    }
  );

  it.each([
    {
      delivery: "a reset during the send",
      telegramUserId: 9806,
      endBrief: async (ownerId: string) => {
        await makeBriefDue(ownerId);
        await runInDurableObject(await agentOf(ownerId), async (instance) => {
          await instance.runtime.runPromise(startBriefSendWithNoAnswer);
          await instance.runTurn();
        });
      },
    },
    {
      delivery: "a send that Telegram did not answer",
      telegramUserId: 9807,
      endBrief: (ownerId: string) =>
        failBrief(ownerId, () => fakeTelegram.answerWith("lose-confirmation")),
    },
  ])(
    "does not list the Approval again after a Brief with $delivery",
    async ({ telegramUserId, endBrief }) => {
      const ownerId = await ownerWithBrief(telegramUserId);
      const asked = await askInTurn({ ownerId, telegramUserId }, archivePage);
      await expireNow(ownerId, asked);
      await endBrief(ownerId);
      resetFakes();
      fakeLastingTools.add("set_schedule").add("change_schedule");

      const next = await fireBrief(ownerId, "Good morning.");

      expect(next).not.toContain(expiredApprovalsRule);
    }
  );

  it("adds no list to the run of another Proactive Message", async () => {
    const ownerId = await ownerWithBrief(9804);
    const asked = await askInTurn(
      { ownerId, telegramUserId: 9804 },
      archivePage
    );
    await expireNow(ownerId, asked);
    const sentBefore = fakeTelegram.sent.length;
    scriptModel([{ say: "A follow-up." }]);

    await runInDurableObject(await agentOf(ownerId), (instance) =>
      instance.runtime.runPromise(
        Effect.gen(function* seedFollowUp() {
          const schedules = yield* Schedules;
          const now = yield* DateTime.now;
          yield* schedules.set({
            action: { _tag: "RunPrompt", prompt: "Check my pages" },
            setBy: "agent",
            dueAt: DateTime.subtract(now, { seconds: 5 }),
            sourceEventId: "seed-follow-up",
          });
        })
      )
    );
    await runInDurableObject(await agentOf(ownerId), (instance) =>
      instance.fireDueSchedules()
    );
    await waitForSentAfter(sentBefore);

    expect(runBlockOfLastCall()).not.toContain(expiredApprovalsRule);
  });
});
