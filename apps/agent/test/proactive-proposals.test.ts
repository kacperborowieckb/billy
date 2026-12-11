import { abortAllDurableObjects, runInDurableObject } from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { textResult } from "../control/fake-mcp-options.ts";
import { encodeApprovalOrigin } from "../src/approval/approval-origin.ts";
import { proposalLimitRefusal } from "../src/approval/draft-approval.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { Journal } from "../src/journal/journal.ts";
import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import { callMcpToolToolName } from "../src/mcp/mcp-tool-names.ts";
import { captureNoteToolName } from "../src/notes/capture-note-tool.ts";
import { closeOpenLoopToolName } from "../src/notes/close-open-loop-tool.ts";
import { OwnerPreferences } from "../src/preferences/owner-preferences.ts";
import { setTimeZoneToolName } from "../src/preferences/set-time-zone-tool.ts";
import { muteProactiveMessageToolName } from "../src/proactive/mute-proactive-message-tool.ts";
import { ProactiveMessages } from "../src/proactive/proactive-messages.ts";
import { briefPrompt } from "../src/schedule/brief-prompt.ts";
import { Schedules } from "../src/schedule/schedules.ts";
import { setScheduleToolName } from "../src/schedule/set-schedule-tool.ts";
import {
  fakeMcpServer,
  fakeMetrics,
  fakeModel,
  fakeReviewerModel,
  fakeTelegram,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import type { ScriptedModelStep } from "./fakes.ts";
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
  toolOutputOf,
  waitForSentAfter,
} from "./mcp-approval-flow.ts";
import type { ProposalRow } from "./mcp-approval-flow.ts";
import { choice, offerOf, offerToRemember } from "./proposal-offers.ts";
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

type ProposingCall = (title: string) => ScriptedModelStep;

const proposingRun = (
  titles: readonly string[],
  callOf: ProposingCall = createPage
) => [...titles.map((title) => callOf(title)), { say: proposalText }];

const proposalKinds = [
  {
    kind: "an MCP write",
    idOffset: 0,
    messagesForTwo: 2,
    callOf: createPage,
  },
  {
    kind: "make_proposal",
    idOffset: 100,
    messagesForTwo: 3,
    callOf: offerToRemember,
  },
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

const sentProactiveCountOf = (ownerId: string) =>
  inAgent(
    ownerId,
    ProactiveMessages.pipe(
      Effect.flatMap((messages) => messages.sentSince(DateTime.makeUnsafe(0)))
    )
  );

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
  scriptModel(proposingRun(titles));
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
      userId: 100_324,
      call: renamePage,
      fire: fireBrief,
    },
    {
      name: "the Brief, a destructive call",
      userId: 100_325,
      call: createPage("Plan"),
      fire: fireBrief,
    },
    {
      name: "a Follow-up, a change call",
      userId: 100_327,
      call: renamePage,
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

  it("of a Brief that read from a service drafts it as untrusted with no review", async () => {
    const ownerId = await ownerWithBrief(100_329);
    scriptModel([
      mcpCallOf(testMcpCatalogId, "search", { query: "pages" }),
      createPage("Plan"),
      { say: proposalText },
    ]);
    const sentBefore = fakeTelegram.sent.length;

    await fireBrief(ownerId);
    await waitForSentAfter(sentBefore, 2);
    await sentProactiveMessage(ownerId);

    expect(fakeReviewerModel.doGenerateCalls).toEqual([]);
    const proposals = await proposalsOf(ownerId);
    expect(proposals.map((row) => row.trust_level)).toEqual(["untrusted"]);
    expect(fakeMcpServer.calls).toEqual([
      { tool: "search", arguments: { query: "pages" } },
    ]);
  });

  it.each(proposalKinds)(
    "counts as one send for the Budget, with two Proposals of $kind",
    async ({ idOffset, messagesForTwo, callOf }) => {
      const ownerId = await ownerWithBrief(7600 + idOffset);
      scriptModel(proposingRun(["One", "Two"], callOf));
      const sentBefore = fakeTelegram.sent.length;

      await fireBrief(ownerId);
      await waitForSentAfter(sentBefore, messagesForTwo);
      await pendingProposals(ownerId, 2);
      await sentProactiveMessage(ownerId);

      expect(await sentProactiveCountOf(ownerId)).toBe(1);
    }
  );

  it.each(proposalKinds)(
    "leaves no Proposal of $kind when the send fails",
    async ({ idOffset, callOf }) => {
      const ownerId = await ownerWithBrief(7601 + idOffset);
      scriptModel(proposingRun(["Plan"], callOf));
      fakeTelegram.answerWith("refuse");

      await fireBrief(ownerId);
      await vi.waitFor(async () => {
        const failed = await sqlIn(
          ownerId,
          "SELECT event_id FROM inbox_events WHERE kind = 'ScheduleFired' AND state = 'failed'"
        );
        expect(failed).toHaveLength(1);
      });

      expect(await approvalsOf(ownerId)).toEqual([]);
      expect(await outcomesJournaled(ownerId)).toEqual([]);
    }
  );
});

describe("a Brief that Quiet Hours held", multiTurnTimeout, () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each(proposalKinds)(
    "drafts its Proposal of $kind only after the hold, and the expiry counts from that draft",
    async ({ idOffset, callOf }) => {
      const ownerId = await ownerWithBrief(7602 + idOffset);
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
      scriptModel(proposingRun(["Plan"], callOf));
      const callsBefore = fakeModel.doGenerateCalls.length;

      await fireBrief(ownerId);
      const heldUntil = await vi.waitFor(async () => {
        const [brief] = await sqlIn<{ next_due_at: string }>(
          ownerId,
          "SELECT next_due_at FROM schedules WHERE text = ?",
          briefPrompt
        );
        expect(Date.parse(brief?.next_due_at ?? "")).toBeGreaterThan(
          Date.now()
        );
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
    }
  );
});

describe("the Outcome of a tap on a Proposal", multiTurnTimeout, () => {
  it("is acted for Approve, with one Journal Entry and one metric", async () => {
    fakeMcpServer.answerWith(() => textResult("Page created"));
    const { ownerId, proposals } = await briefWithProposals(100_331);

    await tapApprove(100_331, proposals[0]);
    await handledPresses(ownerId, 1);

    expect(await outcomeOf(ownerId)).toBe("acted");
    expect(await outcomesJournaled(ownerId)).toEqual(["acted"]);
    expect(outcomeMetrics()).toEqual(["acted"]);
  });

  it("is replied for Reject", async () => {
    const { ownerId, proposals } = await briefWithProposals(100_332);

    await tapReject(100_332, proposals[0]);
    await handledPresses(ownerId, 1);

    expect(await outcomeOf(ownerId)).toBe("replied");
    expect(await outcomesJournaled(ownerId)).toEqual(["replied"]);
    expect(outcomeMetrics()).toEqual(["replied"]);
    expect(fakeMcpServer.calls).toEqual([]);
  });

  it("changes replied of a connected Owner message to acted for Approve", async () => {
    const { ownerId, proposals } = await briefWithProposals(100_333);
    scriptModel([{ say: "Because it is a plan." }]);
    await say(100_333, "why?", fakeTelegram.sent.length);
    await vi.waitFor(async () =>
      expect(await outcomeOf(ownerId)).toBe("replied")
    );

    await tapApprove(100_333, proposals[0]);
    await handledPresses(ownerId, 1);

    expect(await outcomeOf(ownerId)).toBe("acted");
    expect(await outcomesJournaled(ownerId)).toEqual(["replied", "acted"]);
  });

  it("stays acted when the Owner rejects another Proposal of the message after an Approve", async () => {
    const { ownerId, proposals } = await briefWithProposals(100_334, [
      "One",
      "Two",
    ]);

    await tapApprove(100_334, proposals[0]);
    await handledPresses(ownerId, 1);
    await tapReject(100_334, proposals[1]);
    await handledPresses(ownerId, 2);

    expect(await statesOf(ownerId)).toEqual(["executed", "rejected"]);
    expect(await outcomesJournaled(ownerId)).toEqual(["acted"]);
  });

  it("changes replied of a Reject to acted for an Approve of another Proposal", async () => {
    const { ownerId, proposals } = await briefWithProposals(100_335, [
      "One",
      "Two",
    ]);

    await tapReject(100_335, proposals[0]);
    await handledPresses(ownerId, 1);
    await tapApprove(100_335, proposals[1]);
    await handledPresses(ownerId, 2);

    expect(await outcomesJournaled(ownerId)).toEqual(["replied", "acted"]);
  });

  it("is recorded when a reset left the confirmed send without the sent time", async () => {
    const { ownerId, proposals } = await briefWithProposals(100_336);
    await sqlIn(
      ownerId,
      "UPDATE proactive_messages SET sent_message_id = NULL, sent_at = NULL, window_ends_at = NULL"
    );

    await tapReject(100_336, proposals[0]);
    await handledPresses(ownerId, 1);

    expect(await outcomeOf(ownerId)).toBe("replied");
  });

  it.each(proposalKinds)(
    "is recorded for a tap on a Proposal of $kind after a reset during a send that Telegram did not confirm, as one send",
    async ({ idOffset, callOf }) => {
      const userId = 7603 + idOffset;
      const ownerId = await ownerWithBrief(userId);
      scriptModel(proposingRun(["Plan"], callOf));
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

      await press(userId, `reject:${proposal?.pending_approval_id}`, 9100);
      await handledPresses(ownerId, 1);

      expect(await outcomeOf(ownerId)).toBe("replied");
      expect(await sentProactiveCountOf(ownerId)).toBe(1);
    }
  );

  it("is not recorded for a tap on an expired Proposal", async () => {
    const { ownerId, proposals } = await briefWithProposals(100_337);
    await sqlIn(
      ownerId,
      "UPDATE pending_approvals SET expires_at = ?",
      secondsAgo(1)
    );

    await tapApprove(100_337, proposals[0]);
    await handledPresses(ownerId, 1);

    expect(await outcomeOf(ownerId)).toBeNull();
    expect(await outcomesJournaled(ownerId)).toEqual([]);
    expect(fakeMcpServer.calls).toEqual([]);
  });

  it("is not recorded for a Proposal of an owner Scheduled Task", async () => {
    const ownerId = await ownerWithBrief(100_338);
    scriptModel(proposingRun(["Plan"]));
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

    await tapApprove(100_338, proposal);
    await handledPresses(ownerId, 1);

    expect(await statesOf(ownerId)).toEqual(["executed"]);
    expect(await outcomesJournaled(ownerId)).toEqual([]);
    expect(outcomeMetrics()).toEqual([]);
  });
});

const staleTask = "return the library book";

const ownerWithStaleTask = async (userId: number) => {
  const ownerId = await ownerWithBrief(userId);
  scriptModel([
    {
      callTool: captureNoteToolName,
      input: { text: staleTask, openLoop: { kind: "task" } },
    },
    { say: "Kept." },
  ]);
  await say(userId, "keep this task", fakeTelegram.sent.length);
  const [note] = await sqlIn<{ note_id: string }>(
    ownerId,
    "SELECT note_id FROM notes"
  );
  return { ownerId, noteId: note?.note_id ?? "" };
};

const openLoopStatesOf = async (ownerId: string) => {
  const rows = await sqlIn<{ open_loop_state: string }>(
    ownerId,
    "SELECT open_loop_state FROM notes"
  );
  return rows.map((row) => row.open_loop_state);
};

const dropAction = (noteId: string) => ({
  tool: closeOpenLoopToolName,
  input: { noteId, reason: "dropped" },
});

const dropOrKeep = (noteId: string) =>
  offerOf(choice("Drop it", dropAction(noteId)), choice("Keep it"));

const briefOffering = async (
  userId: number,
  stepsOf: (noteId: string) => Parameters<typeof scriptModel>[0],
  fire: (ownerId: string) => Promise<void> = fireBrief
) => {
  const { ownerId, noteId } = await ownerWithStaleTask(userId);
  scriptModel(stepsOf(noteId));
  const sentBefore = fakeTelegram.sent.length;
  await fire(ownerId);
  await waitForSentAfter(sentBefore, 2);
  const proposals = await pendingProposals(ownerId, 1);
  await sentProactiveMessage(ownerId);
  return { ownerId, noteId, proposal: proposals[0] as ProposalRow };
};

const offeringDropOrKeep = (noteId: string) => [
  dropOrKeep(noteId),
  { say: proposalText },
];

const mutedOpenLoopIdsOf = async (ownerId: string) => {
  const mutes = await inAgent(
    ownerId,
    OwnerPreferences.pipe(
      Effect.flatMap((preferences) => preferences.proactiveMutes)
    )
  );
  return mutes.openLoopIds;
};

describe("an Owner message after a tap on a Proposal", multiTurnTimeout, () => {
  it.each([
    {
      name: "a Choice with an action",
      userId: 7630,
      data: "choose0",
      outcome: "acted",
    },
    {
      name: "a Choice with no action",
      userId: 7631,
      data: "choose1",
      outcome: "replied",
    },
  ])(
    "connects after $name, mutes the Open Loops of the Proactive Message, and keeps $outcome",
    async ({ userId, data, outcome }) => {
      const { ownerId, noteId, proposal } = await briefOffering(
        userId,
        offeringDropOrKeep
      );
      scriptModel([{ say: "It is done." }]);
      await press(
        userId,
        `${data}:${proposal.pending_approval_id}`,
        Number(proposal.channel_message_id)
      );
      await handledPresses(ownerId, 1);
      scriptModel([
        { callTool: muteProactiveMessageToolName, input: { action: "mute" } },
        { say: "I will do this less." },
      ]);

      await say(userId, "less of this", fakeTelegram.sent.length);

      await vi.waitFor(async () =>
        expect(await mutedOpenLoopIdsOf(ownerId)).toEqual([noteId])
      );
      expect(
        JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt)
      ).toContain("follows a Proactive Message");
      expect(await outcomesJournaled(ownerId)).toEqual([outcome]);
      expect(outcomeMetrics()).toEqual([outcome]);
    }
  );
});

describe("make_proposal in a Proactive Turn", multiTurnTimeout, () => {
  it.each([{ name: "the Brief", userId: 7610, fire: fireBrief }])(
    "offers the Choices of $name with its message and changes nothing before the tap",
    async ({ userId, fire }) => {
      const { ownerId, proposal } = await briefOffering(
        userId,
        offeringDropOrKeep,
        fire
      );

      const row = await proactiveRowOf(ownerId);
      expect(proposal.origin).toBe(
        encodeApprovalOrigin({
          _tag: "SideSessionRun",
          runEventId: row?.event_id ?? "",
          proactiveMessageEventId: row?.event_id ?? "",
        })
      );
      expect(
        fakeTelegram.sent.at(-1)?.body.reply_markup?.inline_keyboard
      ).toEqual([
        [
          {
            text: "Drop it",
            callback_data: `choose0:${proposal.pending_approval_id}`,
          },
        ],
        [
          {
            text: "Keep it",
            callback_data: `choose1:${proposal.pending_approval_id}`,
          },
        ],
      ]);
      expect(await openLoopStatesOf(ownerId)).toEqual(["open"]);
      expect(row?.outcome).toBeNull();
    }
  );

  it.each([
    {
      name: "a Choice with an action",
      userId: 7612,
      data: "choose0",
      outcome: "acted",
      openLoop: "closed",
    },
    {
      name: "a Choice with no action",
      userId: 7613,
      data: "choose1",
      outcome: "replied",
      openLoop: "open",
    },
  ])(
    "records $outcome for the Proactive Message after a tap on $name",
    async ({ userId, data, outcome, openLoop }) => {
      const { ownerId, proposal } = await briefOffering(
        userId,
        offeringDropOrKeep
      );
      scriptModel([{ say: "It is done." }]);

      await press(
        userId,
        `${data}:${proposal.pending_approval_id}`,
        Number(proposal.channel_message_id)
      );
      await handledPresses(ownerId, 1);

      expect(await openLoopStatesOf(ownerId)).toEqual([openLoop]);
      expect(await outcomesJournaled(ownerId)).toEqual([outcome]);
      expect(outcomeMetrics()).toEqual([outcome]);
    }
  );

  it.each([
    {
      name: "MCP writes after two calls of make_proposal",
      userId: 7615,
      calls: [
        offerToRemember("One"),
        offerToRemember("Two"),
        createPage("Three"),
        createPage("Four"),
      ],
      refusedTool: callMcpToolToolName,
    },
  ])(
    "counts both kinds of Proposal in one limit and refuses $name",
    async ({ userId, calls, refusedTool }) => {
      const ownerId = await ownerWithBrief(userId);
      scriptModel([...calls, { say: proposalText }]);

      await fireBrief(ownerId);
      await sentProactiveMessage(ownerId);

      const limit = defaultBehaviorConfig.maxProposalsPerRun;
      await pendingProposals(ownerId, limit);
      expect(toolOutputOf(refusedTool)).toContain(proposalLimitRefusal(limit));
      expect(fakeMcpServer.calls).toEqual([]);
    }
  );

  it.each([
    {
      name: "a follow-up of the agent",
      userId: 7622,
      flag: {},
      setBy: "agent",
      lineStart: "Set a follow-up, ",
    },
    {
      name: "a Schedule of the Owner when the call says that the Owner asked",
      userId: 7623,
      flag: { ownerAskedForSchedule: true },
      setBy: "owner",
      lineStart: "Set Scheduled Task ",
    },
  ])(
    "stores an offered Schedule after the tap as $name",
    async ({ userId, flag, setBy, lineStart }) => {
      const prompt = "Check the library book";
      const { ownerId, proposal } = await briefOffering(userId, (noteId) => [
        offerOf(
          choice("Check later", {
            tool: setScheduleToolName,
            input: {
              action: { _tag: "RunPrompt", prompt },
              localDueTime: "2099-01-01T09:00",
              openLoopIds: [noteId],
              ...flag,
            },
          })
        ),
        { say: proposalText },
      ]);
      expect(fakeTelegram.sent.at(-1)?.body.text).toContain(lineStart);
      scriptModel([{ say: "It is set." }]);

      await press(
        userId,
        `choose0:${proposal.pending_approval_id}`,
        Number(proposal.channel_message_id)
      );
      await handledPresses(ownerId, 1);

      expect(
        await sqlIn(
          ownerId,
          "SELECT set_by FROM schedules WHERE text = ?",
          prompt
        )
      ).toEqual([{ set_by: setBy }]);
    }
  );

  it("offers a change in a connected service as an action and sends it once, only after the tap", async () => {
    fakeMcpServer.answerWith(() => textResult("Page created"));
    const ownerId = await ownerWithBrief(7621);
    scriptModel([
      offerOf(
        choice("Create it", {
          tool: callMcpToolToolName,
          input: createPage("Plan").input,
        }),
        choice("Leave it")
      ),
      { say: proposalText },
    ]);
    const sentBefore = fakeTelegram.sent.length;
    await fireBrief(ownerId);
    await waitForSentAfter(sentBefore, 2);
    const [proposal] = await pendingProposals(ownerId, 1);
    await sentProactiveMessage(ownerId);
    expect(fakeMcpServer.calls).toEqual([]);
    scriptModel([{ say: "It is done." }]);
    const data = `choose0:${proposal?.pending_approval_id}`;
    const messageId = Number(proposal?.channel_message_id);

    await press(7621, data, messageId);
    await handledPresses(ownerId, 1);
    await press(7621, data, messageId);
    await handledPresses(ownerId, 2);

    expect(fakeMcpServer.calls).toEqual([
      { tool: "create_page", arguments: { title: "Plan" } },
    ]);
    expect(await statesOf(ownerId)).toEqual(["executed"]);
    expect(await outcomesJournaled(ownerId)).toEqual(["acted"]);
  });

  it("of a run that read from a service stores the action as untrusted with no review", async () => {
    const { ownerId, noteId } = await ownerWithStaleTask(7618);
    scriptModel([
      mcpCallOf(testMcpCatalogId, "search", { query: "pages" }),
      offerOf(choice("Drop it", dropAction(noteId))),
      { say: proposalText },
    ]);
    const sentBefore = fakeTelegram.sent.length;

    await fireBrief(ownerId);
    await waitForSentAfter(sentBefore, 2);
    await sentProactiveMessage(ownerId);

    expect(fakeReviewerModel.doGenerateCalls).toEqual([]);
    const proposals = await proposalsOf(ownerId);
    expect(proposals.map((row) => row.trust_level)).toEqual(["untrusted"]);
    expect(await openLoopStatesOf(ownerId)).toEqual(["open"]);
  });
});
