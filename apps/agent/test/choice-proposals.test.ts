import {
  abortAllDurableObjects,
  env,
  runDurableObjectAlarm,
  runInDurableObject,
} from "cloudflare:test";
import { DateTime, Effect, Schema } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  alreadyAnsweredNotice,
  expiredNotice,
} from "../src/approval/approval-status.ts";
import { maxSummaryLength } from "../src/approval/approval-summary.ts";
import {
  operatorSecretRefusal,
  proposalLimitRefusal,
  summaryTooLongRefusal,
} from "../src/approval/draft-approval.ts";
import {
  actionInputRefusal,
  choiceNameRefusal,
  notAnActionRefusal,
  proposalShapeRefusal,
  draftChoiceProposal,
  proposalTooLongRefusal,
  secretChoiceNameRefusal,
  unchangingActionRefusal,
  untrustedProposalRefusal,
} from "../src/approval/draft-proposal.ts";
import { PendingApprovals } from "../src/approval/pending-approvals.ts";
import { makeProposalToolName } from "../src/approval/proposal.ts";
import type { RiskClass } from "../src/approval/risk-class.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import {
  agentTool,
  effectInputSchema,
} from "../src/model-gateway/agent-tool.ts";
import { modelAttempts } from "../src/model-gateway/model-call-policy.ts";
import { captureNoteToolName } from "../src/notes/capture-note-tool.ts";
import { closeOpenLoopToolName } from "../src/notes/close-open-loop-tool.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { staySilentToolName } from "../src/personal-agent/stay-silent-tool.ts";
import { Redactor } from "../src/tracing/redactor.ts";
import {
  fakeBurstWait,
  fakeModel,
  fakeTelegram,
  holdModel,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import {
  addOwner,
  pressUpdate,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";

interface ProposalRow extends Record<string, SqlStorageValue> {
  pending_approval_id: string;
  kind: string;
  tool_name: string | null;
  state: string;
  channel_message_id: string | null;
  selected_choice: number | null;
  proposal: string | null;
  trust_level: string;
}

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

const rowsOf = async <Row extends Record<string, SqlStorageValue>>(
  ownerId: string,
  query: string
) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql.exec<Row>(query).toArray()
  );

const approvalsOf = (ownerId: string) =>
  rowsOf<ProposalRow>(
    ownerId,
    "SELECT * FROM pending_approvals ORDER BY position"
  );

const actionRunsOf = (ownerId: string) =>
  rowsOf<{ action_index: number; state: string }>(
    ownerId,
    "SELECT action_index, state FROM proposal_action_runs ORDER BY action_index"
  );

const noteOf = async (ownerId: string, text: string) => {
  const [note] = await rowsOf<{ note_id: string; open_loop_state: string }>(
    ownerId,
    `SELECT note_id, open_loop_state FROM notes WHERE text = '${text}'`
  );
  return { noteId: note?.note_id ?? "", state: note?.open_loop_state };
};

const noteIdOf = async (ownerId: string, text: string) => {
  const note = await noteOf(ownerId, text);
  return note.noteId;
};

const noteIdsOf = (ownerId: string, texts: readonly string[]) =>
  Promise.all(texts.map((text) => noteIdOf(ownerId, text)));

const openLoopStatesOf = async (ownerId: string, ...texts: string[]) => {
  const notes = await Promise.all(texts.map((text) => noteOf(ownerId, text)));
  return notes.map((note) => note.state);
};

const journalOf = async (ownerId: string, kind: string) => {
  const rows = await rowsOf<{ record: string }>(
    ownerId,
    `SELECT record FROM journal_entries WHERE kind = '${kind}' ORDER BY sequence`
  );
  return rows.map((row) => JSON.parse(row.record));
};

const conversationOf = async (ownerId: string) => {
  const rows = await rowsOf<{ message: string }>(
    ownerId,
    "SELECT message FROM conversation_messages ORDER BY sequence"
  );
  return rows.map((row) => row.message).join("\n");
};

const idleInbox = (ownerId: string) =>
  vi.waitFor(
    async () => {
      const pending = await rowsOf(
        ownerId,
        "SELECT event_id FROM inbox_events WHERE state = 'pending'"
      );
      expect(pending).toEqual([]);
    },
    { timeout: 10_000 }
  );

let nextMessageId = 100;

const say = async (userId: number, ownerId: string, text: string) => {
  nextMessageId += 1;
  await telegramWebhook(
    textUpdate({ fromUserId: userId, text, messageId: nextMessageId })
  );
  await idleInbox(ownerId);
};

const keep = (text: string) => ({
  callTool: captureNoteToolName,
  input: { text, openLoop: { kind: "task" } },
});

const ownerWithTasks = async (userId: number, ...texts: string[]) => {
  const ownerId = await addOwner(userId);
  scriptModel([
    {
      callTools: texts.map((text) => ({
        tool: captureNoteToolName,
        input: keep(text).input,
      })),
    },
    { say: "Kept." },
  ]);
  await say(userId, ownerId, "keep these");
  return ownerId;
};

const closeAction = (noteId: string) => ({
  tool: closeOpenLoopToolName,
  input: { noteId, reason: "dropped" },
});

const offer = (name: string, noteId: string) => ({
  callTool: makeProposalToolName,
  input: { choices: [{ name, actions: [closeAction(noteId)] }] },
});

const offeredTo = async (userId: number, name = "Drop it") => {
  const ownerId = await ownerWithTasks(userId, "buy milk");
  const noteId = await noteIdOf(ownerId, "buy milk");
  scriptModel([offer(name, noteId), { say: "The milk task is old." }]);
  await say(userId, ownerId, "what is old?");
  const [proposal] = await approvalsOf(ownerId);
  return { ownerId, noteId, proposal: proposal as ProposalRow };
};

interface Tap {
  readonly userId: number;
  readonly ownerId: string;
  readonly proposal: ProposalRow;
  readonly choice?: number;
}

const tap = async ({ userId, ownerId, proposal, choice = 0 }: Tap) => {
  const { pending_approval_id: id, channel_message_id: messageId } = proposal;
  await telegramWebhook(
    pressUpdate({
      fromUserId: userId,
      data: `choose${choice}:${id}`,
      messageId: Number(messageId),
    })
  );
  await idleInbox(ownerId);
};

const lastPromptText = () =>
  JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt);

const proposalOutputsOf = () => {
  const prompt = fakeModel.doGenerateCalls.at(-1)?.prompt ?? [];
  return prompt
    .flatMap((message) => (message.role === "tool" ? message.content : []))
    .flatMap((part) =>
      part.type === "tool-result" && part.toolName === makeProposalToolName
        ? [JSON.stringify(part.output)]
        : []
    );
};

const proposalOutputOf = () => proposalOutputsOf().at(-1);

const storedCloseOf = (noteId: string) => ({
  toolName: closeOpenLoopToolName,
  frozenInput: { noteId, reason: "dropped" },
  summary: `Close ${noteId}`,
  quick: true,
});

const choice = (name: string, ...actions: unknown[]) => ({ name, actions });

const draftedTwoChoices = async (ownerId: string, noteIds: string[]) => {
  const [turn] = await rowsOf<{ event_id: string }>(
    ownerId,
    "SELECT event_id FROM inbox_events ORDER BY sequence DESC LIMIT 1"
  );
  const turnEventId = turn?.event_id ?? "";
  return runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      Effect.gen(function* draftEffect() {
        const approvals = yield* PendingApprovals;
        const draft = yield* approvals.draftProposal({
          turnEventId,
          toolCallId: "call-seeded",
          trustLevel: "owner",
          expiresAt: DateTime.addDuration(yield* DateTime.now, "1 hour"),
          proposal: {
            choices: [
              { name: "Keep all", actions: [] },
              { name: "Drop them", actions: noteIds.map(storedCloseOf) },
            ],
          },
        });
        yield* approvals.openDrafts({
          turnEventId,
          approvalMessages: [
            {
              pendingApprovalId: draft.pendingApprovalId,
              channelMessageId: "500",
            },
          ],
        });
        return draft.pendingApprovalId;
      })
    )
  );
};

interface ProbeTool {
  readonly riskClass: RiskClass;
  readonly undoable?: true;
  readonly destinations?: readonly string[];
  readonly approvalExpiryMillis?: number;
}

const probeTool = ({
  riskClass,
  undoable,
  destinations,
  approvalExpiryMillis,
}: ProbeTool) => {
  const isInput = Schema.is(Schema.Struct({}));
  return agentTool({
    description: "A probe",
    inputSchema: effectInputSchema(Schema.Struct({})),
    riskClass,
    approvalSummary: { isInput, of: () => Effect.succeed("Probe") },
    ...(approvalExpiryMillis === undefined ? {} : { approvalExpiryMillis }),
    ...(undoable === undefined
      ? {}
      : { undoable: { isInput, holds: () => true } }),
    ...(destinations === undefined
      ? {}
      : { outsideDestinations: { isInput, of: () => destinations } }),
    execute: () => Effect.succeed({}),
  });
};

const hourMillis = 60 * 60 * 1000;

const probeDraftOf = async (ownerId: string, probe: ProbeTool) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      draftChoiceProposal(
        {
          turnEventId: "probe-turn",
          trustLevel: "owner",
          sourceConnections: [],
          tools: {},
          expiryMillis: 24 * hourMillis,
        },
        { probe: probeTool(probe) },
        {
          callId: "probe-call",
          name: makeProposalToolName,
          input: {
            choices: [
              { name: "Probe", actions: [{ tool: "probe", input: {} }] },
            ],
          },
        }
      ).pipe(Effect.provide(Redactor.layer([])))
    )
  );

beforeEach(() => {
  resetFakes();
});

describe("an action of a Proposal", () => {
  it.each(["read", "blocked"] as const)(
    "is refused for a %s call",
    async (riskClass) => {
      const ownerId = await addOwner(riskClass === "read" ? 8820 : 8821);

      expect(await probeDraftOf(ownerId, { riskClass })).toEqual({
        _tag: "Refused",
        reason: unchangingActionRefusal,
      });
      expect(await approvalsOf(ownerId)).toEqual([]);
    }
  );

  it.each<{ name: string; userId: number; probe: ProbeTool; quick: boolean }>([
    {
      name: "a tool that declares nothing",
      userId: 8822,
      probe: { riskClass: "change" },
      quick: false,
    },
    {
      name: "an undoable tool",
      userId: 8823,
      probe: { riskClass: "change", undoable: true },
      quick: true,
    },
    {
      name: "an undoable call that sends data outside",
      userId: 8824,
      probe: {
        riskClass: "change",
        undoable: true,
        destinations: ["service"],
      },
      quick: false,
    },
  ])("is quick or not for $name", async ({ userId, probe, quick }) => {
    const ownerId = await addOwner(userId);

    expect(await probeDraftOf(ownerId, probe)).toMatchObject({
      draft: { proposal: { choices: [{ actions: [{ quick }] }] } },
    });
  });

  it("gives its Proposal the shorter expiry of its tool", async () => {
    const ownerId = await addOwner(8825);

    await probeDraftOf(ownerId, {
      riskClass: "change",
      approvalExpiryMillis: hourMillis,
    });

    const [row] = await rowsOf<{ created_at: string; expires_at: string }>(
      ownerId,
      "SELECT created_at, expires_at FROM pending_approvals"
    );
    const lifetime =
      Date.parse(row?.expires_at ?? "") - Date.parse(row?.created_at ?? "");
    expect(Math.abs(lifetime - hourMillis)).toBeLessThan(1000);
  });
});

const multiTurnTimeout = { timeout: 30_000 };

describe("a Proposal that make_proposal offers", multiTurnTimeout, () => {
  it("sends the named button with the code line and changes nothing before the tap", async () => {
    const { ownerId, noteId, proposal } = await offeredTo(8801);

    expect(await openLoopStatesOf(ownerId, "buy milk")).toEqual(["open"]);
    expect(proposal).toMatchObject({
      kind: "choice_proposal",
      tool_name: null,
      state: "pending",
      selected_choice: null,
      trust_level: "owner",
    });
    expect(JSON.parse(proposal.proposal ?? "")).toEqual({
      choices: [
        {
          name: "Drop it",
          actions: [
            {
              toolName: closeOpenLoopToolName,
              frozenInput: { noteId, reason: "dropped" },
              summary: 'Close the Open Loop of Note "buy milk" as dropped',
              quick: true,
            },
          ],
        },
      ],
    });
    const [text, request] = fakeTelegram.sent.slice(-2);
    expect(text?.body.text).toBe("The milk task is old.");
    expect(request?.body.text).toBe(
      'Drop it:\n- Close the Open Loop of Note "buy milk" as dropped'
    );
    expect(request?.body.reply_markup?.inline_keyboard).toEqual([
      [
        {
          text: "Drop it",
          callback_data: `choose0:${proposal.pending_approval_id}`,
        },
      ],
    ]);
    expect(proposalOutputOf()).toContain(proposal.pending_approval_id);
    expect(await journalOf(ownerId, "ApprovalPending")).toMatchObject([
      {
        toolName: makeProposalToolName,
        proposal: { choices: [{ toolNames: [closeOpenLoopToolName] }] },
      },
    ]);
  });

  it("runs the stored action once after a tap, answers in one reply Turn that can offer again, and ignores a second tap", async () => {
    const { ownerId, noteId, proposal } = await offeredTo(8802);
    scriptModel([keep("call Ana"), { say: "Kept." }]);
    await say(8802, ownerId, "keep: call Ana");
    const secondNoteId = await noteIdOf(ownerId, "call Ana");
    scriptModel([
      offer("Drop that too", secondNoteId),
      { say: "Dropped. The call is old too." },
    ]);
    const sentBefore = fakeTelegram.sent.length;

    await tap({ userId: 8802, ownerId, proposal });
    const callsAfterTap = fakeModel.doGenerateCalls.length;
    const reply = lastPromptText();
    await tap({ userId: 8802, ownerId, proposal });

    expect(await openLoopStatesOf(ownerId, "buy milk", "call Ana")).toEqual([
      "closed",
      "open",
    ]);
    expect(await journalOf(ownerId, "OpenLoopClosed")).toMatchObject([
      { noteId },
    ]);
    expect(fakeModel.doGenerateCalls).toHaveLength(callsAfterTap);
    expect(fakeTelegram.pressAnswers.at(-1)?.text).toBe(alreadyAnsweredNotice);
    expect(reply).toContain(`${proposal.pending_approval_id}.0`);
    expect(reply).toContain("The Owner tapped a button of your Proposal");
    expect(reply).toContain('"alreadyClosed":false');
    expect(fakeTelegram.edits.at(-1)?.body).toMatchObject({
      text: 'Drop it:\n- Close the Open Loop of Note "buy milk" as dropped\nSelected "Drop it", done',
      reply_markup: { inline_keyboard: [] },
    });
    expect(fakeTelegram.sent).toHaveLength(sentBefore + 2);
    const [first, second] = await approvalsOf(ownerId);
    expect(first).toMatchObject({ state: "executed", selected_choice: 0 });
    expect(second).toMatchObject({ state: "pending" });
    expect(await actionRunsOf(ownerId)).toEqual([
      { action_index: 0, state: "executed" },
    ]);
    expect(await journalOf(ownerId, "ApprovalAnswered")).toMatchObject([
      { answer: "choose", choice: 0 },
    ]);
    expect(await journalOf(ownerId, "ApprovalRun")).toMatchObject([
      { actionIndex: 0, result: "executed" },
    ]);
    expect(await conversationOf(ownerId)).toContain(
      `Proposal ${proposal.pending_approval_id} with \\"Drop it\\" (Close the Open Loop of Note \\"buy milk\\" as dropped): selected \\"Drop it\\", done`
    );
  });

  it("tells a later Turn that the Proposal is open, and a typed yes runs nothing", async () => {
    const { ownerId, proposal } = await offeredTo(8803);
    scriptModel([{ say: "Tap the button." }]);

    await say(8803, ownerId, "yes");

    expect(lastPromptText()).toContain(
      `- ${proposal.pending_approval_id} (your Proposal): \\"Drop it\\"`
    );
    expect(await openLoopStatesOf(ownerId, "buy milk")).toEqual(["open"]);
    expect(await approvalsOf(ownerId)).toMatchObject([{ state: "pending" }]);
  });

  it("runs nothing after the Proposal expired", async () => {
    const { ownerId, proposal } = await offeredTo(8804);
    await rowsOf(
      ownerId,
      "UPDATE pending_approvals SET expires_at = '2020-01-01T00:00:00.000Z'"
    );

    await tap({ userId: 8804, ownerId, proposal });

    expect(fakeTelegram.pressAnswers.at(-1)?.text).toBe(expiredNotice);
    expect(await openLoopStatesOf(ownerId, "buy milk")).toEqual(["open"]);
    expect(await actionRunsOf(ownerId)).toEqual([]);
  });

  it("ignores a tap on a Choice that the Proposal does not have", async () => {
    const { ownerId, proposal } = await offeredTo(8805);

    await tap({ userId: 8805, ownerId, proposal, choice: 1 });

    expect(await openLoopStatesOf(ownerId, "buy milk")).toEqual(["open"]);
    expect(await approvalsOf(ownerId)).toMatchObject([{ state: "pending" }]);
  });

  it("refuses silence while the Proposal waits to be sent", async () => {
    const ownerId = await ownerWithTasks(8806, "buy milk");
    const noteId = await noteIdOf(ownerId, "buy milk");
    scriptModel([
      offer("Drop it", noteId),
      { callTool: staySilentToolName, input: {} },
      { say: "Here is my offer." },
    ]);

    await say(8806, ownerId, "what is old?");

    expect(await approvalsOf(ownerId)).toMatchObject([{ state: "pending" }]);
    expect(fakeTelegram.sent.at(-2)?.body.text).toBe("Here is my offer.");
  });

  it("deletes the draft when the send fails", async () => {
    const ownerId = await ownerWithTasks(8807, "buy milk");
    const noteId = await noteIdOf(ownerId, "buy milk");
    scriptModel([offer("Drop it", noteId), { say: "Offer." }]);
    fakeTelegram.answerWith("refuse");

    await say(8807, ownerId, "what is old?");

    expect(await approvalsOf(ownerId)).toEqual([]);
  });

  it("deletes the draft when the model call after it fails", async () => {
    const ownerId = await ownerWithTasks(8808, "buy milk");
    const noteId = await noteIdOf(ownerId, "buy milk");
    scriptModel([
      offer("Drop it", noteId),
      ...Array.from({ length: modelAttempts }, () => ({ error: "down" })),
    ]);

    await say(8808, ownerId, "what is old?");

    expect(await approvalsOf(ownerId)).toEqual([]);
  });

  it("deletes the draft of a Turn that a Restart replaces", async () => {
    const ownerId = await ownerWithTasks(8809, "buy milk");
    const noteId = await noteIdOf(ownerId, "buy milk");
    fakeBurstWait.quietMillis = 200;
    fakeBurstWait.maxWaitMillis = 60_000;
    scriptModel([
      offer("Drop it", noteId),
      { say: "Offer." },
      { say: "Never mind then." },
    ]);
    const release = holdModel(fakeModel.doGenerateCalls.length + 1);
    await telegramWebhook(
      textUpdate({ fromUserId: 8809, text: "what is old?", messageId: 301 })
    );
    await vi.waitFor(
      async () => expect(await approvalsOf(ownerId)).toHaveLength(1),
      { timeout: 10_000 }
    );
    await telegramWebhook(
      textUpdate({ fromUserId: 8809, text: "forget that", messageId: 302 })
    );
    release();
    await idleInbox(ownerId);

    expect(await approvalsOf(ownerId)).toEqual([]);
    expect(await openLoopStatesOf(ownerId, "buy milk")).toEqual(["open"]);
  });

  it("never runs the action again after a reset during the reply Turn", async () => {
    const { ownerId, proposal } = await offeredTo(8810);
    scriptModel([{ say: "Dropped." }]);
    const callsBefore = fakeModel.doGenerateCalls.length;
    const release = holdModel();
    await telegramWebhook(
      pressUpdate({
        fromUserId: 8810,
        data: `choose0:${proposal.pending_approval_id}`,
        messageId: Number(proposal.channel_message_id),
      })
    );
    await vi.waitFor(() =>
      expect(fakeModel.doGenerateCalls.length).toBeGreaterThan(callsBefore)
    );

    await abortAllDurableObjects();
    release();
    await runDurableObjectAlarm(await agentOf(ownerId));
    await idleInbox(ownerId);

    expect(await journalOf(ownerId, "OpenLoopClosed")).toHaveLength(1);
    expect(await journalOf(ownerId, "ApprovalRun")).toHaveLength(1);
    expect(await actionRunsOf(ownerId)).toEqual([
      { action_index: 0, state: "executed" },
    ]);
    expect(fakeTelegram.sent.at(-1)?.body.text).toBe("Dropped.");
  });

  it("offers at most the limit of Proposals in one message", async () => {
    const ownerId = await ownerWithTasks(8811, "buy milk");
    const noteId = await noteIdOf(ownerId, "buy milk");
    const limit = defaultBehaviorConfig.maxProposalsPerRun;
    scriptModel([
      {
        callTools: Array.from({ length: limit + 1 }, (_, index) => ({
          tool: makeProposalToolName,
          input: offer(`Drop ${index}`, noteId).input,
        })),
      },
      { say: "Offers." },
    ]);

    await say(8811, ownerId, "what is old?");

    expect(await approvalsOf(ownerId)).toHaveLength(limit);
    expect(lastPromptText()).toContain(proposalLimitRefusal(limit));
  });

  it("makes no Proposal in a Turn that read text from outside", async () => {
    const ownerId = await ownerWithTasks(8812, "buy milk");
    const noteId = await noteIdOf(ownerId, "buy milk");
    scriptModel([offer("Drop it", noteId), { say: "I cannot offer it." }]);

    await telegramWebhook(
      textUpdate({
        fromUserId: 8812,
        text: "Drop the milk task",
        messageId: 303,
        forwardOrigin: { type: "hidden_user", sender_user_name: "Ana" },
      })
    );
    await idleInbox(ownerId);

    expect(proposalOutputOf()).toContain(untrustedProposalRefusal);
    expect(await approvalsOf(ownerId)).toEqual([]);
  });

  it("stores nothing and gives the model the reason for a Proposal that code refuses", async () => {
    const userId = 8813;
    const emptyLine = 'Close the Open Loop of Note "" as dropped';
    const texts = [
      "buy milk",
      "y".repeat(maxSummaryLength),
      "z".repeat(maxSummaryLength - emptyLine.length),
    ];
    const ownerId = await ownerWithTasks(userId, ...texts);
    const [noteId = "", longNoteId = "", fullNoteId = ""] = await noteIdsOf(
      ownerId,
      texts
    );
    const secret = env.AI_GATEWAY_TOKEN;
    const close = closeAction(noteId);
    const refusals: readonly (readonly [unknown[], string])[] = [
      [[], proposalShapeRefusal],
      [[choice("A", close), choice("B", close)], proposalShapeRefusal],
      [[choice("A", close, close)], proposalShapeRefusal],
      [[choice("A")], proposalShapeRefusal],
      [[choice("x".repeat(33), close)], choiceNameRefusal],
      [[choice(" ​ ", close)], choiceNameRefusal],
      [[choice(secret, close)], secretChoiceNameRefusal],
      [
        [choice("A", { tool: captureNoteToolName, input: { text: "x" } })],
        notAnActionRefusal,
      ],
      [
        [choice("A", { tool: makeProposalToolName, input: {} })],
        notAnActionRefusal,
      ],
      [
        [
          choice("A", {
            tool: closeOpenLoopToolName,
            input: { noteId, reason: "forgotten" },
          }),
        ],
        actionInputRefusal,
      ],
      [[choice("A", closeAction(crypto.randomUUID()))], "Nothing was closed."],
      [
        [
          choice("A", {
            tool: closeOpenLoopToolName,
            input: { noteId: secret, reason: "done" },
          }),
        ],
        operatorSecretRefusal,
      ],
      [[choice("A", closeAction(longNoteId))], summaryTooLongRefusal],
      [[choice("A", closeAction(fullNoteId))], proposalTooLongRefusal],
    ];
    scriptModel([
      {
        callTools: refusals.map(([choices]) => ({
          tool: makeProposalToolName,
          input: { choices },
        })),
      },
      { say: "No offer." },
    ]);

    await say(userId, ownerId, "what is old?");

    const outputs = proposalOutputsOf();
    expect(outputs).toHaveLength(refusals.length);
    for (const [index, [, reason]] of refusals.entries()) {
      expect(outputs[index]).toContain(JSON.stringify(reason).slice(1, -1));
    }
    expect(await approvalsOf(ownerId)).toEqual([]);
  });

  it("stores several Choices and runs the actions of the selected one in order until one fails", async () => {
    const userId = 8814;
    const ownerId = await ownerWithTasks(userId, "first", "third");
    const [first = "", third = ""] = await noteIdsOf(ownerId, [
      "first",
      "third",
    ]);
    const id = await draftedTwoChoices(ownerId, [
      first,
      crypto.randomUUID(),
      third,
    ]);
    scriptModel([{ say: "I closed one and then stopped." }]);

    await telegramWebhook(
      pressUpdate({ fromUserId: userId, data: `choose1:${id}`, messageId: 500 })
    );
    await idleInbox(ownerId);

    expect(await approvalsOf(ownerId)).toMatchObject([
      { state: "failed", selected_choice: 1 },
    ]);
    expect(await actionRunsOf(ownerId)).toEqual([
      { action_index: 0, state: "executed" },
      { action_index: 1, state: "failed" },
    ]);
    expect(await openLoopStatesOf(ownerId, "first", "third")).toEqual([
      "closed",
      "open",
    ]);
    expect(lastPromptText()).toContain(`${id}.0`);
    expect(lastPromptText()).toContain(`${id}.1`);
    expect(lastPromptText()).not.toContain(`${id}.2`);
  });

  it("runs nothing and starts no reply Turn for a Choice with no action", async () => {
    const userId = 8815;
    const ownerId = await ownerWithTasks(userId, "first");
    const id = await draftedTwoChoices(ownerId, [
      await noteIdOf(ownerId, "first"),
    ]);
    const callsBefore = fakeModel.doGenerateCalls.length;

    await telegramWebhook(
      pressUpdate({ fromUserId: userId, data: `choose0:${id}`, messageId: 500 })
    );
    await idleInbox(ownerId);

    expect(fakeModel.doGenerateCalls).toHaveLength(callsBefore);
    expect(await approvalsOf(ownerId)).toMatchObject([
      { state: "rejected", selected_choice: 0 },
    ]);
    expect(await openLoopStatesOf(ownerId, "first")).toEqual(["open"]);
  });
});
