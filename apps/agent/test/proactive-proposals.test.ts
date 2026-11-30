import { abortAllDurableObjects, runInDurableObject } from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { textResult } from "../control/fake-mcp-options.ts";
import { encodeApprovalOrigin } from "../src/approval/approval-origin.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { Journal } from "../src/journal/journal.ts";
import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import { OwnerPreferences } from "../src/preferences/owner-preferences.ts";
import { setTimeZoneToolName } from "../src/preferences/set-time-zone-tool.ts";
import { ProactiveMessages } from "../src/proactive/proactive-messages.ts";
import { briefPrompt } from "../src/schedule/brief-prompt.ts";
import { Schedules } from "../src/schedule/schedules.ts";
import {
  fakeMcpServer,
  fakeMetrics,
  fakeModel,
  fakeReviewerModel,
  fakeTelegram,
  resetFakes,
  scriptModel,
  scriptReviewer,
} from "./fakes.ts";
import {
  agentOf,
  approvalsOf,
  buttonsOf,
  mcpCallOf,
  ownerWithConnection,
  pendingProposals,
  press,
  pressApprove,
  proposalsOf,
  say,
  statesOf,
  waitForSentAfter,
} from "./mcp-approval-flow.ts";
import type { ProposalRow } from "./mcp-approval-flow.ts";
import { quietHoursAndBriefLaterToday } from "./quiet-hours-setup.ts";

const timeZone = "Europe/Warsaw";
const followUpPrompt = "Check my pages";
const proposalText = "I can do it, tap Approve.";

const createPage = (title: string) =>
  mcpCallOf(testMcpCatalogId, "create_page", { title });

const renamePage = mcpCallOf(testMcpCatalogId, "rename_page", {
  id: "1",
  title: "Plan",
});

const archivePage = mcpCallOf(testMcpCatalogId, "archive_page", { id: "1" });

const proposingRun = (...titles: readonly string[]) => [
  ...titles.map((title) => createPage(title)),
  { say: proposalText },
];

type AgentServices = Journal | OwnerPreferences | ProactiveMessages | Schedules;

const inAgent = async <A, E>(
  ownerId: string,
  effect: Effect.Effect<A, E, AgentServices>
) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(effect)
  );

const sqlIn = async <Row extends Record<string, SqlStorageValue>>(
  ownerId: string,
  query: string,
  ...bindings: SqlStorageValue[]
) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql.exec<Row>(query, ...bindings).toArray()
  );

const ownerWithBrief = async (telegramUserId: number) => {
  const ownerId = await ownerWithConnection(telegramUserId);
  scriptModel([
    { callTool: setTimeZoneToolName, input: { timeZone } },
    { say: "Done" },
  ]);
  await say(telegramUserId, "I live in Warsaw", 0);
  await inAgent(ownerId, quietHoursAndBriefLaterToday(timeZone));
  return ownerId;
};

const fireDueSchedules = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.fireDueSchedules()
  );

const secondsAgo = (seconds: number) =>
  DateTime.formatIso(DateTime.subtract(DateTime.nowUnsafe(), { seconds }));

const fireBrief = async (ownerId: string) => {
  await sqlIn(
    ownerId,
    "UPDATE schedules SET next_due_at = ? WHERE text = ?",
    secondsAgo(5),
    briefPrompt
  );
  await fireDueSchedules(ownerId);
};

const fireFollowUp = async (ownerId: string) => {
  await inAgent(
    ownerId,
    Effect.gen(function* seedEffect() {
      const schedules = yield* Schedules;
      const now = yield* DateTime.now;
      yield* schedules.set({
        action: { _tag: "RunPrompt", prompt: followUpPrompt },
        setBy: "agent",
        dueAt: DateTime.subtract(now, { seconds: 5 }),
        sourceEventId: "seed-follow-up",
      });
    })
  );
  await fireDueSchedules(ownerId);
};

const proactiveRowOf = async (ownerId: string) => {
  const rows = await sqlIn<{
    event_id: string;
    outcome: string | null;
    sent_at: string | null;
  }>(ownerId, "SELECT event_id, outcome, sent_at FROM proactive_messages");
  expect(rows).toHaveLength(1);
  return rows[0];
};

const outcomeOf = async (ownerId: string) => {
  const row = await proactiveRowOf(ownerId);
  return row?.outcome;
};

const sentProactiveMessage = (ownerId: string) =>
  vi.waitFor(async () => {
    const row = await proactiveRowOf(ownerId);
    expect(row?.sent_at).not.toBeNull();
    return row;
  });

const briefWithProposals = async (
  userId: number,
  titles: readonly string[] = ["Plan"]
) => {
  const ownerId = await ownerWithBrief(userId);
  scriptModel(proposingRun(...titles));
  const sentBefore = fakeTelegram.sent.length;
  await fireBrief(ownerId);
  await waitForSentAfter(sentBefore, 2);
  const proposals = await pendingProposals(ownerId, titles.length);
  await sentProactiveMessage(ownerId);
  return { ownerId, proposals };
};

const handledPresses = (ownerId: string, count: number) =>
  vi.waitFor(async () => {
    const rows = await sqlIn(
      ownerId,
      "SELECT event_id FROM inbox_events WHERE kind = 'ApprovalAnswered' AND state = 'done'"
    );
    expect(rows).toHaveLength(count);
  });

const tapApprove = async (
  userId: number,
  proposal: ProposalRow | undefined
) => {
  scriptModel([{ say: "It is done." }]);
  await pressApprove(userId, proposal as ProposalRow);
};

const tapReject = (userId: number, proposal: ProposalRow | undefined) =>
  press(
    userId,
    `reject:${proposal?.pending_approval_id}`,
    Number(proposal?.channel_message_id)
  );

const outcomesJournaled = async (ownerId: string) => {
  const entries = await inAgent(
    ownerId,
    Journal.pipe(Effect.flatMap((journal) => journal.read))
  );
  return entries.flatMap(({ record }) =>
    record._tag === "ProactiveMessageOutcome" ? [record.outcome] : []
  );
};

const outcomeMetrics = () =>
  fakeMetrics.dataPoints
    .filter((point) => point.blobs?.[0] === "outcome")
    .map((point) => point.blobs?.[1]);

beforeEach(() => {
  resetFakes();
});

const multiTurnTimeout = { timeout: 30_000 };

describe("a Proposal of a Proactive Turn", multiTurnTimeout, () => {
  it.each([
    {
      name: "the Brief, a change call",
      userId: 9420,
      call: renamePage,
      fire: fireBrief,
    },
    {
      name: "the Brief, a needsApproval call",
      userId: 9421,
      call: createPage("Plan"),
      fire: fireBrief,
    },
    {
      name: "the Brief, a destructive call",
      userId: 9422,
      call: archivePage,
      fire: fireBrief,
    },
    {
      name: "a Follow-up, a change call",
      userId: 9423,
      call: renamePage,
      fire: fireFollowUp,
    },
    {
      name: "a Follow-up, a needsApproval call",
      userId: 9424,
      call: createPage("Plan"),
      fire: fireFollowUp,
    },
  ])(
    "is drafted for $name, with the buttons on its message and no write before the tap",
    async ({ userId, call, fire }) => {
      const ownerId = await ownerWithBrief(userId);
      scriptModel([call, { say: proposalText }]);
      const sentBefore = fakeTelegram.sent.length;

      await fire(ownerId);
      await waitForSentAfter(sentBefore, 2);

      const [proposal] = await pendingProposals(ownerId, 1);
      const row = await sentProactiveMessage(ownerId);
      expect(fakeMcpServer.calls).toEqual([]);
      expect(proposal?.origin).toBe(
        encodeApprovalOrigin({
          _tag: "SideSessionRun",
          runEventId: row?.event_id ?? "",
          proactiveMessageEventId: row?.event_id ?? "",
        })
      );
      const [reply, request] = fakeTelegram.sent.slice(-2);
      expect(reply?.body.text).toBe(proposalText);
      expect(request?.body.reply_markup?.inline_keyboard).toEqual([
        buttonsOf(proposal as ProposalRow),
      ]);
      expect(row?.outcome).toBeNull();
    }
  );

  it.each([
    {
      name: "drafts it as untrusted when the reviewer allows it",
      userId: 9427,
      review: { answer: "allow" } as const,
      drafts: ["untrusted"],
    },
    {
      name: "drafts nothing when the reviewer refuses it",
      userId: 9428,
      review: { answer: "refuse", reason: "Not from the Owner." } as const,
      drafts: [],
    },
  ])(
    "of a Brief that read from a service goes to Auto-review and $name",
    async ({ userId, review, drafts }) => {
      const ownerId = await ownerWithBrief(userId);
      scriptReviewer([review]);
      scriptModel([
        mcpCallOf(testMcpCatalogId, "search", { query: "pages" }),
        createPage("Plan"),
        { say: proposalText },
      ]);
      const sentBefore = fakeTelegram.sent.length;

      await fireBrief(ownerId);
      await waitForSentAfter(sentBefore, 1 + drafts.length);
      await sentProactiveMessage(ownerId);

      expect(fakeReviewerModel.doGenerateCalls).toHaveLength(1);
      const proposals = await proposalsOf(ownerId);
      expect(proposals.map((row) => row.trust_level)).toEqual(drafts);
      expect(fakeMcpServer.calls).toEqual([
        { tool: "search", arguments: { query: "pages" } },
      ]);
    }
  );

  it("counts as one send for the Budget, with two Proposals", async () => {
    const { ownerId } = await briefWithProposals(9425, ["One", "Two"]);

    const sent = await inAgent(
      ownerId,
      ProactiveMessages.pipe(
        Effect.flatMap((messages) => messages.sentSince(DateTime.makeUnsafe(0)))
      )
    );

    expect(sent).toBe(1);
  });
});

describe("a Brief that Quiet Hours held", multiTurnTimeout, () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("drafts its Proposal only after the hold, and the expiry counts from that draft", async () => {
    const ownerId = await ownerWithBrief(9426);
    const zone = DateTime.zoneMakeNamedUnsafe(timeZone);
    const clockAt = (offsetHours: number) => {
      const { hour, minute } = DateTime.toParts(
        DateTime.setZone(
          DateTime.add(DateTime.nowUnsafe(), { hours: offsetHours }),
          zone
        )
      );
      return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
    };
    await inAgent(
      ownerId,
      OwnerPreferences.pipe(
        Effect.flatMap((preferences) =>
          preferences.setQuietHours(
            { start: clockAt(-1), end: clockAt(2) },
            defaultBehaviorConfig.quietHours,
            "test-setup"
          )
        )
      )
    );
    scriptModel(proposingRun("Plan"));
    const callsBefore = fakeModel.doGenerateCalls.length;

    await fireBrief(ownerId);
    const heldUntil = await vi.waitFor(async () => {
      const [brief] = await sqlIn<{ next_due_at: string }>(
        ownerId,
        "SELECT next_due_at FROM schedules WHERE text = ?",
        briefPrompt
      );
      expect(Date.parse(brief?.next_due_at ?? "")).toBeGreaterThan(Date.now());
      return Date.parse(brief?.next_due_at ?? "");
    });

    expect(fakeModel.doGenerateCalls).toHaveLength(callsBefore);
    expect(await approvalsOf(ownerId)).toEqual([]);

    const sentBefore = fakeTelegram.sent.length;

    vi.setSystemTime(heldUntil + 1000);
    await fireDueSchedules(ownerId);
    await runInDurableObject(await agentOf(ownerId), (instance) =>
      instance.runTurn()
    );
    await waitForSentAfter(sentBefore, 2);
    const [proposal] = await pendingProposals(ownerId, 1);

    const draftedAt = Date.parse(proposal?.created_at ?? "");
    expect(draftedAt).toBeGreaterThan(heldUntil);
    expect(Date.parse(proposal?.expires_at ?? "") - draftedAt).toBe(
      defaultBehaviorConfig.pendingApprovalExpiryMillis
    );
    expect(fakeMcpServer.calls).toEqual([]);
  });
});

describe("the Outcome of a tap on a Proposal", multiTurnTimeout, () => {
  it("is acted for Approve, with one Journal Entry and one metric", async () => {
    fakeMcpServer.answerWith(() => textResult("Page created"));
    const { ownerId, proposals } = await briefWithProposals(9430);

    await tapApprove(9430, proposals[0]);
    await handledPresses(ownerId, 1);

    expect(await outcomeOf(ownerId)).toBe("acted");
    expect(await outcomesJournaled(ownerId)).toEqual(["acted"]);
    expect(outcomeMetrics()).toEqual(["acted"]);
  });

  it("is replied for Reject", async () => {
    const { ownerId, proposals } = await briefWithProposals(9431);

    await tapReject(9431, proposals[0]);
    await handledPresses(ownerId, 1);

    expect(await outcomeOf(ownerId)).toBe("replied");
    expect(await outcomesJournaled(ownerId)).toEqual(["replied"]);
    expect(outcomeMetrics()).toEqual(["replied"]);
    expect(fakeMcpServer.calls).toEqual([]);
  });

  it("changes replied of a connected Owner message to acted for Approve", async () => {
    const { ownerId, proposals } = await briefWithProposals(9432);
    scriptModel([{ say: "Because it is a plan." }]);
    await say(9432, "why?", fakeTelegram.sent.length);
    await vi.waitFor(async () =>
      expect(await outcomeOf(ownerId)).toBe("replied")
    );

    await tapApprove(9432, proposals[0]);
    await handledPresses(ownerId, 1);

    expect(await outcomeOf(ownerId)).toBe("acted");
    expect(await outcomesJournaled(ownerId)).toEqual(["replied", "acted"]);
  });

  it("stays acted when the Owner rejects another Proposal of the message after an Approve", async () => {
    const { ownerId, proposals } = await briefWithProposals(9433, [
      "One",
      "Two",
    ]);

    await tapApprove(9433, proposals[0]);
    await handledPresses(ownerId, 1);
    await tapReject(9433, proposals[1]);
    await handledPresses(ownerId, 2);

    expect(await statesOf(ownerId)).toEqual(["executed", "rejected"]);
    expect(await outcomesJournaled(ownerId)).toEqual(["acted"]);
  });

  it("changes replied of a Reject to acted for an Approve of another Proposal", async () => {
    const { ownerId, proposals } = await briefWithProposals(9434, [
      "One",
      "Two",
    ]);

    await tapReject(9434, proposals[0]);
    await handledPresses(ownerId, 1);
    await tapApprove(9434, proposals[1]);
    await handledPresses(ownerId, 2);

    expect(await outcomesJournaled(ownerId)).toEqual(["replied", "acted"]);
  });

  it("is recorded when a reset left the confirmed send without the sent time", async () => {
    const { ownerId, proposals } = await briefWithProposals(9435);
    await sqlIn(
      ownerId,
      "UPDATE proactive_messages SET sent_message_id = NULL, sent_at = NULL, window_ends_at = NULL"
    );

    await tapReject(9435, proposals[0]);
    await handledPresses(ownerId, 1);

    expect(await outcomeOf(ownerId)).toBe("replied");
  });

  it("is recorded for a tap after a reset during a send that Telegram did not confirm, as one send", async () => {
    const ownerId = await ownerWithBrief(9438);
    scriptModel(proposingRun("Plan"));
    const sentBefore = fakeTelegram.sent.length;
    const releaseSends = fakeTelegram.holdSends();
    await fireBrief(ownerId);
    await waitForSentAfter(sentBefore);
    await abortAllDurableObjects();
    await runInDurableObject(await agentOf(ownerId), (instance) =>
      instance.runTurn()
    );
    releaseSends();
    const [proposal] = await pendingProposals(ownerId, 1);
    expect(await proactiveRowOf(ownerId)).toMatchObject({ sent_at: null });

    await press(9438, `reject:${proposal?.pending_approval_id}`, 9100);
    await handledPresses(ownerId, 1);

    expect(await outcomeOf(ownerId)).toBe("replied");
    const sent = await inAgent(
      ownerId,
      ProactiveMessages.pipe(
        Effect.flatMap((messages) => messages.sentSince(DateTime.makeUnsafe(0)))
      )
    );
    expect(sent).toBe(1);
  });

  it("is not recorded for a tap on an expired Proposal", async () => {
    const { ownerId, proposals } = await briefWithProposals(9436);
    await sqlIn(
      ownerId,
      "UPDATE pending_approvals SET expires_at = ?",
      secondsAgo(1)
    );

    await tapApprove(9436, proposals[0]);
    await handledPresses(ownerId, 1);

    expect(await outcomeOf(ownerId)).toBeNull();
    expect(await outcomesJournaled(ownerId)).toEqual([]);
    expect(fakeMcpServer.calls).toEqual([]);
  });

  it("is not recorded for a Proposal of an owner Scheduled Task", async () => {
    const ownerId = await ownerWithBrief(9437);
    scriptModel(proposingRun("Plan"));
    const sentBefore = fakeTelegram.sent.length;
    await inAgent(
      ownerId,
      Effect.gen(function* seedEffect() {
        const schedules = yield* Schedules;
        const now = yield* DateTime.now;
        yield* schedules.set({
          action: { _tag: "RunPrompt", prompt: followUpPrompt },
          setBy: "owner",
          dueAt: DateTime.subtract(now, { seconds: 5 }),
          sourceEventId: "seed-task",
        });
      })
    );
    await fireDueSchedules(ownerId);
    await waitForSentAfter(sentBefore, 2);
    const [proposal] = await pendingProposals(ownerId, 1);

    await tapApprove(9437, proposal);
    await handledPresses(ownerId, 1);

    expect(await statesOf(ownerId)).toEqual(["executed"]);
    expect(await outcomesJournaled(ownerId)).toEqual([]);
    expect(outcomeMetrics()).toEqual([]);
  });
});
