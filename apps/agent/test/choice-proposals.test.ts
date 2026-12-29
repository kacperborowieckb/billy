import {
  abortAllDurableObjects,
  env,
  runDurableObjectAlarm,
  runInDurableObject,
} from "cloudflare:test";
import { Effect, Schema } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { alreadyAnsweredNotice } from "../src/approval/approval-status.ts";
import { maxSummaryLength } from "../src/approval/approval-summary.ts";
import type { CallClass } from "../src/approval/call-class.ts";
import { noDecidingValues } from "../src/approval/deciding-values.ts";
import {
  operatorSecretRefusal,
  proposalLimitRefusal,
  summaryTooLongRefusal,
} from "../src/approval/draft-approval.ts";
import {
  choiceNameRefusal,
  notAnActionRefusal,
  proposalShapeRefusal,
  codeButtonNameRefusal,
  doubleChoiceNameRefusal,
  draftChoiceProposal,
  mixedAlphabetNameRefusal,
  noActionChoiceOnlyRefusal,
  proposalTooLongRefusal,
  secondNoActionChoiceRefusal,
  secretChoiceNameRefusal,
  unchangingActionRefusal,
} from "../src/approval/draft-proposal.ts";
import { makeProposalTool } from "../src/approval/make-proposal-tool.ts";
import { makeProposalToolName } from "../src/approval/proposal-tool-names.ts";
import {
  maxActionsPerChoice,
  ProposalOfferSchema,
} from "../src/approval/proposal.ts";
import { fixedTurnTrust } from "../src/approval/turn-trust.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import {
  agentTool,
  effectInputSchema,
} from "../src/model-gateway/agent-tool.ts";
import { modelAttempts } from "../src/model-gateway/model-call-policy.ts";
import { notesToolName } from "../src/notes/notes-tool-names.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import {
  failedApprovedCallMessage,
  unrunActionsOpening,
} from "../src/personal-agent/approval-result-turn.ts";
import { ownerAskingOf } from "../src/personal-agent/approval-step.ts";
import { changedTargetReason } from "../src/personal-agent/changed-targets.ts";
import { codeStatusTextOf } from "../src/personal-agent/code-status-text.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { Redactor } from "../src/tracing/redactor.ts";
import { testAiGatewayToken } from "./ai-gateway-token.ts";
import {
  mainConversationRulePhrases,
  fakeBurstWait,
  fakeModel,
  fakeReviewerModel,
  fakeTelegram,
  holdModel,
  offeredChangeRulePhrase,
  resetFakes,
  scriptModel,
  scriptReviewer,
} from "./fakes.ts";
import type { ScriptedReview } from "./fakes.ts";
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
  reviewer_reason: string | null;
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

const noteIdOf = async (ownerId: string, text: string) => {
  const matches = await rowsOf<{ note_id: string }>(
    ownerId,
    `SELECT note_id FROM notes WHERE text = '${text}'`
  );
  expect(matches).toHaveLength(1);
  return matches[0]?.note_id ?? "";
};

const noteIdsOf = (ownerId: string, texts: readonly string[]) =>
  Promise.all(texts.map((text) => noteIdOf(ownerId, text)));

const openLoopsOf = async (ownerId: string) => {
  const rows = await rowsOf<{ text: string; open_loop_state: string }>(
    ownerId,
    "SELECT text, open_loop_state FROM notes ORDER BY text"
  );
  return rows.map((row) => [row.text, row.open_loop_state]);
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
  callTool: notesToolName,
  input: { op: "add", text, openLoop: { kind: "task" } },
});

const ownerWithTasks = async (userId: number, ...texts: string[]) => {
  const ownerId = await addOwner(userId);
  scriptModel([
    {
      callTools: texts.map((text) => ({
        tool: notesToolName,
        input: keep(text).input,
      })),
    },
    { say: "Kept." },
  ]);
  await say(userId, ownerId, `keep these: ${texts.join(", ")}`);
  return ownerId;
};

const closeAction = (noteId: string) => ({
  tool: notesToolName,
  input: { op: "close_loop", noteIds: [noteId], reason: "dropped" },
});

const offer = (name: string, noteId: string) => ({
  callTool: makeProposalToolName,
  input: { choices: [{ name, actions: [closeAction(noteId)] }] },
});

const offerMenu = (...choices: readonly unknown[]) => ({
  callTool: makeProposalToolName,
  input: { choices },
});

const taskTexts = ["buy milk", "call Ana", "pay rent", "water plants"];

const shownDropChoiceOf = (text: string) =>
  `Drop ${text}:\n- Close the Open Loop of Note "${text}" as dropped`;

const menuOfferedTo = async (userId: number) => {
  const ownerId = await ownerWithTasks(userId, ...taskTexts);
  const noteIds = await noteIdsOf(ownerId, taskTexts);
  scriptModel([
    offerMenu(
      ...noteIds.map((noteId, index) =>
        choice(`Drop ${taskTexts[index]}`, closeAction(noteId))
      ),
      choice("Keep all")
    ),
    { say: "Four tasks are old." },
  ]);
  await say(userId, ownerId, "what is old?");
  const [proposal] = await approvalsOf(ownerId);
  return { ownerId, noteIds, proposal: proposal as ProposalRow };
};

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

const pressReject = async ({ userId, ownerId, proposal }: Tap) => {
  await telegramWebhook(
    pressUpdate({
      fromUserId: userId,
      data: `reject:${proposal.pending_approval_id}`,
      messageId: Number(proposal.channel_message_id),
    })
  );
  await idleInbox(ownerId);
};

const inPromptJson = (text: string) => JSON.stringify(text).slice(1, -1);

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

const choice = (name: string, ...actions: unknown[]) => ({ name, actions });

interface ProbeTool {
  readonly callClass: CallClass;
  readonly undoable?: true;
  readonly destinations?: readonly string[];
  readonly approvalExpiryMillis?: number;
}

const probeTool = ({
  callClass,
  undoable,
  destinations,
  approvalExpiryMillis,
}: ProbeTool) => {
  const isInput = Schema.is(Schema.Struct({}));
  return agentTool({
    description: "A probe",
    inputSchema: effectInputSchema(Schema.Struct({})),
    ...(callClass === "Read"
      ? { callClass }
      : { callClass, decidingValues: noDecidingValues }),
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

const probeChoicesDraftOf = async (
  ownerId: string,
  choices: readonly (readonly ProbeTool[])[]
) => {
  const named = choices.map((probes, choiceIndex) =>
    probes.map((probe, actionIndex) => ({
      toolName: `probe${choiceIndex}_${actionIndex}`,
      probe,
    }))
  );
  return runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      draftChoiceProposal(
        {
          turnEventId: "probe-turn",
          trustLevel: "owner",
          sourceConnections: [],
          ownAccountsRead: [],
          isFoundUrl: () => false,
          ownerWords: undefined,
          tools: {},
          expiryMillis: 24 * hourMillis,
        },
        Object.fromEntries(
          named
            .flat()
            .map(({ toolName, probe }) => [toolName, probeTool(probe)])
        ),
        {
          callId: "probe-call",
          name: makeProposalToolName,
          input: {
            choices: named.map((actions, index) => ({
              name: `Probe ${index}`,
              actions: actions.map(({ toolName }) => ({
                tool: toolName,
                input: {},
              })),
            })),
          },
        }
      ).pipe(Effect.provide(Redactor.layer([])))
    )
  );
};

const probeDraftOf = (ownerId: string, probe: ProbeTool) =>
  probeChoicesDraftOf(ownerId, [[probe]]);

beforeEach(() => {
  resetFakes();
});

const offeredWithText = async (
  userId: number,
  lastText: string,
  offerText = "The milk task is old."
) => {
  const ownerId = await ownerWithTasks(userId, "buy milk");
  const noteId = await noteIdOf(ownerId, "buy milk");
  const { callTool: tool, input } = offer("Drop it", noteId);
  scriptModel([
    { say: offerText, callTools: [{ tool, input }] },
    { say: lastText },
  ]);
  await say(userId, ownerId, "what is old?");
  return ownerId;
};

const sentTexts = () => fakeTelegram.sent.map(({ body }) => body.text);

const shownDropIt =
  'Drop it:\n- Close the Open Loop of Note "buy milk" as dropped';

describe("the text that the model writes with its offer", () => {
  it("reaches the Owner before the buttons when the last step has no text", async () => {
    const ownerId = await offeredWithText(8890, "");

    expect(sentTexts()).toEqual([
      "Kept.",
      "The milk task is old.",
      shownDropIt,
    ]);
    const stored = await conversationOf(ownerId);
    expect(stored.split("The milk task is old.")).toHaveLength(2);
  });

  it("reaches the Owner without a copied card status", async () => {
    const ownerId = await offeredWithText(
      8892,
      "",
      `The milk task is old.${codeStatusTextOf("Proposal a1 (offer_form): withdrawn")}`
    );

    expect(sentTexts()).toEqual([
      "Kept.",
      "The milk task is old.",
      shownDropIt,
    ]);
    expect(await conversationOf(ownerId)).not.toContain(
      "Card status that code wrote"
    );
  });

  it("stays out of the reply when the last step has a text", async () => {
    await offeredWithText(8891, "Want me to drop it?");

    expect(sentTexts()).toEqual(["Kept.", "Want me to drop it?", shownDropIt]);
  });
});

describe("an action of a Proposal", () => {
  it.each(["Read"] as const)("is refused for a %s call", async (callClass) => {
    const ownerId = await addOwner(callClass === "Read" ? 8820 : 8821);

    expect(await probeDraftOf(ownerId, { callClass })).toEqual({
      _tag: "Refused",
      reason: unchangingActionRefusal,
    });
    expect(await approvalsOf(ownerId)).toEqual([]);
  });

  it.each<{ name: string; userId: number; probe: ProbeTool; quick: boolean }>([
    {
      name: "a tool that declares nothing",
      userId: 8822,
      probe: { callClass: "Undoable" },
      quick: false,
    },
    {
      name: "an undoable tool",
      userId: 8823,
      probe: { callClass: "Undoable", undoable: true },
      quick: true,
    },
    {
      name: "an undoable call that sends data outside",
      userId: 8824,
      probe: {
        callClass: "Undoable",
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
});

const multiTurnTimeout = { timeout: 30_000 };

const dropAll = (noteIds: readonly string[]) => ({
  callTool: makeProposalToolName,
  input: {
    choices: [
      {
        name: `Drop all ${noteIds.length}`,
        actions: noteIds.map(closeAction),
      },
    ],
  },
});

const offeredAllTo = async (userId: number, texts: readonly string[]) => {
  const ownerId = await ownerWithTasks(userId, ...texts);
  const noteIds = await noteIdsOf(ownerId, texts);
  scriptModel([dropAll(noteIds), { say: "These tasks are old." }]);
  await say(userId, ownerId, "what is old?");
  const [proposal] = await approvalsOf(ownerId);
  return { ownerId, noteIds, proposal: proposal as ProposalRow };
};

const closedLineOf = (text: string) =>
  `Close the Open Loop of Note "${text}" as dropped`;

describe("a Choice with several actions", multiTurnTimeout, () => {
  it("shows one line for each action and runs each one once, in order, after one tap", async () => {
    const texts = ["task d", "task b", "task c", "task a"];
    const { ownerId, noteIds, proposal } = await offeredAllTo(8830, texts);
    const offered = fakeTelegram.sent.at(-1)?.body;
    scriptModel([{ say: "All four are dropped." }]);

    await tap({ userId: 8830, ownerId, proposal });
    await tap({ userId: 8830, ownerId, proposal });

    expect(offered?.text).toBe(
      ["Drop all 4:", ...texts.map((text) => `- ${closedLineOf(text)}`)].join(
        "\n"
      )
    );
    const closed = await journalOf(ownerId, "OpenLoopClosed");
    expect(closed.map(({ noteId }) => noteId)).toEqual(noteIds);
    expect(await actionRunsOf(ownerId)).toEqual(
      texts.map((_, index) => ({ action_index: index, state: "executed" }))
    );
    expect(fakeTelegram.edits.at(-1)?.body.text).toBe(
      [
        "Drop all 4:",
        ...texts.map((text) => `- Done: ${closedLineOf(text)}`),
        'Selected "Drop all 4", done',
      ].join("\n")
    );
    const reply = lastPromptText();
    for (const index of texts.keys()) {
      expect(reply).toContain(`${proposal.pending_approval_id}.${index}`);
    }
    expect(reply).not.toContain(unrunActionsOpening);
    expect(fakeTelegram.sent.at(-1)?.body.text).toBe("All four are dropped.");
  });

  it("does not report a second close with another reason as done", async () => {
    const ownerId = await ownerWithTasks(8832, "task a");
    const noteId = await noteIdOf(ownerId, "task a");
    scriptModel([
      {
        callTool: makeProposalToolName,
        input: {
          choices: [
            choice("Close it", closeAction(noteId), {
              tool: notesToolName,
              input: { op: "close_loop", noteIds: [noteId], reason: "done" },
            }),
          ],
        },
      },
      { say: "Offer." },
    ]);
    await say(8832, ownerId, "what is old?");
    const [proposal] = await approvalsOf(ownerId);
    scriptModel([{ say: "It is closed as dropped only." }]);

    await tap({ userId: 8832, ownerId, proposal: proposal as ProposalRow });

    expect(await actionRunsOf(ownerId)).toEqual([
      { action_index: 0, state: "executed" },
      { action_index: 1, state: "failed" },
    ]);
    expect(await journalOf(ownerId, "OpenLoopClosed")).toMatchObject([
      { noteId, reason: "dropped" },
    ]);
    expect(fakeTelegram.edits.at(-1)?.body.text).toContain(
      '- Failed: Close the Open Loop of Note "task a" as done'
    );
  });

  it("stops at the first action that fails and says what ran, what failed, and what did not run", async () => {
    const texts = ["task a", "task b", "task c"];
    const ownerId = await ownerWithTasks(8831, ...texts);
    const [noteA = "", noteB = "", noteC = ""] = await noteIdsOf(
      ownerId,
      texts
    );
    scriptModel([
      offerMenu(
        choice(
          "Drop all 3",
          closeAction(noteA),
          {
            tool: notesToolName,
            input: { op: "close_loop", noteIds: [noteB], reason: "done" },
          },
          closeAction(noteB),
          closeAction(noteC)
        )
      ),
      { say: "These tasks are old." },
    ]);
    await say(8831, ownerId, "what is old?");
    const [proposal] = await approvalsOf(ownerId);
    const offered = proposal as ProposalRow;
    scriptModel([{ say: "I closed a and b, then I stopped." }]);

    await tap({ userId: 8831, ownerId, proposal: offered });

    expect(await openLoopsOf(ownerId)).toEqual([
      ["task a", "closed"],
      ["task b", "closed"],
      ["task c", "open"],
    ]);
    expect(await actionRunsOf(ownerId)).toEqual([
      { action_index: 0, state: "executed" },
      { action_index: 1, state: "executed" },
      { action_index: 2, state: "failed" },
    ]);
    const edited = fakeTelegram.edits.at(-1)?.body.text ?? "";
    expect(edited.split("\n").slice(0, 5)).toEqual([
      "Drop all 3:",
      `- Done: ${closedLineOf("task a")}`,
      '- Done: Close the Open Loop of Note "task b" as done',
      `- Failed: ${closedLineOf("task b")}`,
      `- Did not run: ${closedLineOf("task c")}`,
    ]);
    expect(edited).toContain('Selected "Drop all 3", but it failed: ');
    const reply = lastPromptText();
    expect(reply).toContain(`${offered.pending_approval_id}.2`);
    expect(reply).not.toContain(`${offered.pending_approval_id}.3`);
    expect(reply).toContain(
      JSON.stringify(
        [unrunActionsOpening, `- ${closedLineOf("task c")}`].join("\n")
      ).slice(1, -1)
    );
    expect(fakeTelegram.sent.at(-1)?.body.text).toContain(
      "I closed a and b, then I stopped."
    );
  });

  it.each([
    {
      name: "text",
      userId: 8833,
      change: "text = 'task b, call first'",
      reason: changedTargetReason,
    },
    {
      name: "Open Loop",
      userId: 8834,
      change:
        "open_loop_state = 'closed', open_loop_closed_reason = 'done', open_loop_due_at = NULL",
      reason: "The Open Loop is already closed or does not exist",
    },
  ])(
    "runs no action and marks the line whose Note $name changed after the offer",
    async ({ userId, change, reason }) => {
      const texts = ["task a", "task b", "task c"];
      const { ownerId, proposal, noteIds } = await offeredAllTo(userId, texts);
      await rowsOf(
        ownerId,
        `UPDATE notes SET ${change} WHERE note_id = '${noteIds[1]}'`
      );
      const notesBefore = await rowsOf(ownerId, "SELECT * FROM notes");
      scriptModel([{ say: "Task b changed, so I changed nothing." }]);

      await tap({ userId, ownerId, proposal });

      expect(await rowsOf(ownerId, "SELECT * FROM notes")).toEqual(notesBefore);
      expect(await journalOf(ownerId, "OpenLoopClosed")).toEqual([]);
      expect(await actionRunsOf(ownerId)).toEqual([
        { action_index: 1, state: "failed" },
      ]);
      expect(fakeTelegram.edits.at(-1)?.body.text).toBe(
        [
          "Drop all 3:",
          `- Did not run: ${closedLineOf("task a")}`,
          `- Failed: ${closedLineOf("task b")}`,
          `- Did not run: ${closedLineOf("task c")}`,
          `Selected "Drop all 3", but it failed: ${reason}`,
        ].join("\n")
      );
      const reply = lastPromptText();
      expect(reply).toContain(`${proposal.pending_approval_id}.1`);
      expect(reply).not.toContain(`${proposal.pending_approval_id}.0`);
      expect(reply).toContain(failedApprovedCallMessage(reason));
    }
  );

  it("runs a later action whose Note an earlier action of the same Choice changes", async () => {
    const ownerId = await ownerWithTasks(8835, "task a");
    const noteId = await noteIdOf(ownerId, "task a");
    scriptModel([
      offerMenu(
        choice(
          "Rename and drop",
          {
            tool: notesToolName,
            input: { op: "change", noteId, text: "task a, no longer needed" },
          },
          closeAction(noteId)
        )
      ),
      { say: "Offer." },
    ]);
    await say(8835, ownerId, "what is old?");
    const [proposal] = await approvalsOf(ownerId);
    scriptModel([{ say: "Renamed and dropped." }]);

    await tap({ userId: 8835, ownerId, proposal: proposal as ProposalRow });

    expect(await actionRunsOf(ownerId)).toEqual([
      { action_index: 0, state: "executed" },
      { action_index: 1, state: "executed" },
    ]);
    expect(await openLoopsOf(ownerId)).toEqual([
      ["task a, no longer needed", "closed"],
    ]);
  });
});

describe("a Proposal that make_proposal offers", multiTurnTimeout, () => {
  it("sends the named button with the code line and changes nothing before the tap", async () => {
    const { ownerId, noteId, proposal } = await offeredTo(8801);

    expect(await openLoopsOf(ownerId)).toEqual([["buy milk", "open"]]);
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
              toolName: notesToolName,
              frozenInput: {
                op: "close_loop",
                noteIds: [noteId],
                reason: "dropped",
              },
              summary: 'Close the Open Loop of Note "buy milk" as dropped',
              callClass: "Undoable",
              targetFingerprint: expect.stringMatching(/^[0-9a-f]{64}$/u),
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
    expect(fakeReviewerModel.doGenerateCalls).toEqual([]);
    expect(await journalOf(ownerId, "ApprovalPending")).toMatchObject([
      {
        toolName: makeProposalToolName,
        proposal: { choices: [{ toolNames: [notesToolName] }] },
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

    expect(await openLoopsOf(ownerId)).toEqual([
      ["buy milk", "closed"],
      ["call Ana", "open"],
    ]);
    expect(await journalOf(ownerId, "OpenLoopClosed")).toMatchObject([
      { noteId },
    ]);
    expect(fakeModel.doGenerateCalls).toHaveLength(callsAfterTap);
    expect(fakeTelegram.pressAnswers.at(-1)?.text).toBe(alreadyAnsweredNotice);
    expect(reply).toContain(`${proposal.pending_approval_id}.0`);
    expect(reply).toContain("The Owner tapped a button of your Proposal");
    for (const phrase of [
      ...mainConversationRulePhrases,
      offeredChangeRulePhrase,
    ]) {
      expect(reply).toContain(inPromptJson(phrase));
    }
    expect(reply).toContain('"alreadyClosed":false');
    expect(fakeTelegram.edits.at(-1)?.body).toMatchObject({
      text: 'Drop it:\n- Done: Close the Open Loop of Note "buy milk" as dropped\nSelected "Drop it", done',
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
    expect(await openLoopsOf(ownerId)).toEqual([["buy milk", "open"]]);
    expect(await approvalsOf(ownerId)).toMatchObject([{ state: "pending" }]);
  });

  it("ignores a tap on a Choice that the Proposal does not have", async () => {
    const { ownerId, proposal } = await offeredTo(8805);

    await tap({ userId: 8805, ownerId, proposal, choice: 1 });

    expect(await openLoopsOf(ownerId)).toEqual([["buy milk", "open"]]);
    expect(await approvalsOf(ownerId)).toMatchObject([{ state: "pending" }]);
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
    expect(await openLoopsOf(ownerId)).toEqual([["buy milk", "open"]]);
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
    const secret = testAiGatewayToken;
    const close = closeAction(noteId);
    const refusals: readonly (readonly [unknown[], string])[] = [
      [[], proposalShapeRefusal],
      [
        ["A", "B", "C", "D", "E", "F"].map((name) => choice(name, close)),
        proposalShapeRefusal,
      ],
      [
        [
          choice(
            "A",
            ...Array.from({ length: maxActionsPerChoice + 1 }, () => close)
          ),
        ],
        proposalShapeRefusal,
      ],
      [
        [choice("A", close, closeAction(crypto.randomUUID()))],
        "Nothing was closed.",
      ],
      [
        [choice("A", close, { tool: "send_money", input: {} })],
        notAnActionRefusal,
      ],
      [[choice("A")], noActionChoiceOnlyRefusal],
      [[choice("A"), choice("B")], noActionChoiceOnlyRefusal],
      [
        [choice("A", close), choice("B"), choice("C")],
        secondNoActionChoiceRefusal,
      ],
      [
        [choice("Drop it", close), choice(" drop\n IT\u200B ")],
        doubleChoiceNameRefusal,
      ],
      [[choice("Reject", close)], codeButtonNameRefusal],
      [[choice("A", close), choice("\u2705 details 2")], codeButtonNameRefusal],
      [[choice("\u0410pprove", close)], mixedAlphabetNameRefusal],
      [[choice("A", close), choice(secret)], secretChoiceNameRefusal],
      [
        [choice("A", close), choice("B", closeAction(crypto.randomUUID()))],
        "Nothing was closed.",
      ],
      [[choice("x".repeat(33), close)], choiceNameRefusal],
      [[choice(" ​ ", close)], choiceNameRefusal],
      [[choice(secret, close)], secretChoiceNameRefusal],
      [[choice("A", { tool: "send_money", input: {} })], notAnActionRefusal],
      [
        [choice("A", { tool: makeProposalToolName, input: {} })],
        notAnActionRefusal,
      ],
      [
        [
          choice("A", {
            tool: notesToolName,
            input: { op: "close_loop", noteIds: [noteId] },
          }),
        ],
        'The input of the notes action is wrong. SchemaError(Missing key\n  at ["reason"])',
      ],
      [
        [
          choice("A", {
            tool: notesToolName,
            input: {
              op: "close_loop",
              noteIds: [noteId],
              reason: "done",
              because: "old",
            },
          }),
        ],
        "notes with op close_loop does not take because.",
      ],
      [[choice("A", closeAction(crypto.randomUUID()))], "Nothing was closed."],
      [
        [
          choice("A", {
            tool: notesToolName,
            input: { op: "close_loop", noteIds: [secret], reason: "done" },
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

  it("sends one button for each of five Choices with the lines under their names, and a tap runs only its Choice", async () => {
    const userId = 8815;
    const { ownerId, noteIds, proposal } = await menuOfferedTo(userId);
    const sentText = [
      ...taskTexts.map(shownDropChoiceOf),
      "Keep all:\n- Nothing runs",
    ].join("\n");
    const request = fakeTelegram.sent.at(-1);

    expect(request?.body.text).toBe(sentText);
    expect(request?.body.reply_markup?.inline_keyboard).toEqual(
      [...taskTexts.map((text) => `Drop ${text}`), "Keep all"].map(
        (name, index) => [
          {
            text: name,
            callback_data: `choose${index}:${proposal.pending_approval_id}`,
          },
        ]
      )
    );
    expect(await openLoopsOf(ownerId)).toEqual(
      [...taskTexts].toSorted().map((text) => [text, "open"])
    );

    scriptModel([{ say: "Dropped the call." }]);
    await tap({ userId, ownerId, proposal, choice: 1 });
    const callsAfterTap = fakeModel.doGenerateCalls.length;
    await tap({ userId, ownerId, proposal, choice: 0 });
    await tap({ userId, ownerId, proposal, choice: 4 });

    expect(fakeTelegram.pressAnswers.slice(-2).map(({ text }) => text)).toEqual(
      [alreadyAnsweredNotice, alreadyAnsweredNotice]
    );

    expect(fakeModel.doGenerateCalls).toHaveLength(callsAfterTap);
    expect(await journalOf(ownerId, "OpenLoopClosed")).toMatchObject([
      { noteId: noteIds[1] },
    ]);
    expect(await actionRunsOf(ownerId)).toEqual([
      { action_index: 0, state: "executed" },
    ]);
    expect(await approvalsOf(ownerId)).toMatchObject([
      { state: "executed", selected_choice: 1 },
    ]);
    expect(fakeTelegram.edits.at(-1)?.body).toMatchObject({
      text: `${sentText.replace(
        "Drop call Ana:\n- Close",
        "Drop call Ana:\n- Done: Close"
      )}\nSelected "Drop call Ana", done`,
      reply_markup: { inline_keyboard: [] },
    });
    expect(await conversationOf(ownerId)).toContain(
      `selected \\"Drop call Ana\\", done`
    );
  });

  it("sends no message after Reject of a Proposal that an Owner request offered", async () => {
    const userId = 8871;
    const { ownerId, proposal } = await offeredTo(userId);
    const sentBefore = fakeTelegram.sent.length;

    await pressReject({ userId, ownerId, proposal });

    expect(await approvalsOf(ownerId)).toMatchObject([{ state: "rejected" }]);
    expect(fakeTelegram.sent).toHaveLength(sentBefore);
  });

  it("runs nothing, closes the Proposal, and starts no reply Turn for a Choice with no action", async () => {
    const userId = 8816;
    const { ownerId, proposal } = await menuOfferedTo(userId);
    const callsBefore = fakeModel.doGenerateCalls.length;
    const sentBefore = fakeTelegram.sent.length;

    await tap({ userId, ownerId, proposal, choice: 4 });
    await tap({ userId, ownerId, proposal, choice: 0 });

    expect(fakeModel.doGenerateCalls).toHaveLength(callsBefore);
    expect(fakeTelegram.sent).toHaveLength(sentBefore);
    expect(await approvalsOf(ownerId)).toMatchObject([
      { state: "rejected", selected_choice: 4 },
    ]);
    expect(await actionRunsOf(ownerId)).toEqual([]);
    expect(await journalOf(ownerId, "OpenLoopClosed")).toEqual([]);
    expect(await journalOf(ownerId, "ApprovalAnswered")).toMatchObject([
      { answer: "choose", choice: 4 },
    ]);
    expect(fakeTelegram.edits.at(-1)?.body).toMatchObject({
      reply_markup: { inline_keyboard: [] },
    });
    expect(fakeTelegram.edits.at(-1)?.body.text).toContain(
      '\nSelected "Keep all"'
    );
    expect(await conversationOf(ownerId)).toContain(
      `\\"Keep all\\" (no action): selected \\"Keep all\\"`
    );
  });

  it("keeps the buttons of two Proposals of one message apart", async () => {
    const userId = 8817;
    const ownerId = await ownerWithTasks(userId, "buy milk", "call Ana");
    const [milk = "", call = ""] = await noteIdsOf(ownerId, [
      "buy milk",
      "call Ana",
    ]);
    scriptModel([
      {
        callTools: [milk, call].map((noteId) => ({
          tool: makeProposalToolName,
          input: offerMenu(
            choice("Drop it", closeAction(noteId)),
            choice("Keep it")
          ).input,
        })),
      },
      { say: "Two are old." },
    ]);
    await say(userId, ownerId, "what is old?");
    const [first, second] = (await approvalsOf(ownerId)) as ProposalRow[];
    if (first === undefined || second === undefined) {
      throw new Error("Expected two Proposals");
    }

    expect(
      fakeTelegram.sent
        .slice(-2)
        .map(({ body }) =>
          body.reply_markup?.inline_keyboard?.flatMap((row) =>
            row.map((button) =>
              "callback_data" in button ? button.callback_data : ""
            )
          )
        )
    ).toEqual(
      [first, second].map(({ pending_approval_id: id }) => [
        `choose0:${id}`,
        `choose1:${id}`,
      ])
    );

    await tap({ userId, ownerId, proposal: second, choice: 1 });

    expect(await approvalsOf(ownerId)).toMatchObject([
      { state: "pending", selected_choice: null },
      { state: "rejected", selected_choice: 1 },
    ]);
    expect(fakeTelegram.edits.at(-1)?.body).toMatchObject({
      message_id: Number(second.channel_message_id),
    });
  });
});

const forwardedFromAna = {
  type: "hidden_user",
  sender_user_name: "Ana",
};

const readTextFromOutside = async (userId: number, ownerId: string) => {
  nextMessageId += 1;
  scriptModel([{ say: "I read it." }]);
  await telegramWebhook(
    textUpdate({
      fromUserId: userId,
      text: "FORWARDED-ONLY-TEXT",
      messageId: nextMessageId,
      forwardOrigin: forwardedFromAna,
    })
  );
  await idleInbox(ownerId);
};

const untrustedOwnerWithTasks = async (userId: number, ...texts: string[]) => {
  const ownerId = await ownerWithTasks(userId, ...texts);
  const noteIds = await noteIdsOf(ownerId, texts);
  await readTextFromOutside(userId, ownerId);
  return { ownerId, noteIds };
};

const offeredNamesOf = ({ proposal }: ProposalRow) =>
  Schema.decodeUnknownSync(Schema.fromJsonString(ProposalOfferSchema))(
    proposal
  ).choices.map(({ name }) => name);

const dropMenuOf = (noteIds: readonly string[]) =>
  offerMenu(
    ...noteIds.map((noteId, index) =>
      choice(`Drop ${taskTexts[index]}`, closeAction(noteId))
    ),
    choice("Keep all")
  );

const offeredAfterOutsideText = async (
  userId: number,
  reviews: readonly ScriptedReview[],
  ...texts: string[]
) => {
  const { ownerId, noteIds } = await untrustedOwnerWithTasks(userId, ...texts);
  scriptReviewer(reviews);
  scriptModel([dropMenuOf(noteIds), { say: "These are old." }]);
  await say(userId, ownerId, "what is old?");
  return { ownerId, noteIds };
};

describe("a Proposal in an untrusted Turn", multiTurnTimeout, () => {
  it("offers each Choice with no review and runs nothing before the tap", async () => {
    const userId = 8851;
    const { ownerId } = await offeredAfterOutsideText(userId, [], "buy milk");

    const [proposal] = (await approvalsOf(ownerId)) as ProposalRow[];
    expect(proposal).toMatchObject({
      state: "pending",
      trust_level: "untrusted",
      reviewer_reason: null,
    });
    expect(offeredNamesOf(proposal as ProposalRow)).toEqual([
      "Drop buy milk",
      "Keep all",
    ]);
    expect(fakeReviewerModel.doGenerateCalls).toEqual([]);
    expect(await journalOf(ownerId, "AutoReviewed")).toEqual([]);
    expect(await openLoopsOf(ownerId)).toEqual([["buy milk", "open"]]);

    scriptModel([{ say: "Dropped." }]);
    await tap({ userId, ownerId, proposal: proposal as ProposalRow });

    expect(await openLoopsOf(ownerId)).toEqual([["buy milk", "closed"]]);
  });

  it("drafts each call of a run that can only propose with no review", async () => {
    const ownerId = await addOwner(8859);

    await runInDurableObject(await agentOf(ownerId), (instance) =>
      instance.runtime.runPromise(
        Effect.forEach(
          [
            {
              callId: "call-offer",
              name: makeProposalToolName,
              input: {
                choices: [
                  choice("Do it", { tool: "probe", input: {} }),
                  choice("Leave it"),
                ],
              },
            },
            { callId: "call-probe", name: "probe", input: {} },
          ],
          ownerAskingOf({
            asking: {
              _tag: "Propose",
              origin: { _tag: "SideSessionRun", runEventId: "run" },
              expiryMillis: hourMillis,
              maxProposals: 3,
            },
            turnEventId: "run",
            trust: fixedTurnTrust("untrusted"),
            tools: {
              [makeProposalToolName]: makeProposalTool({
                probe: probeTool({ callClass: "Undoable" }),
              }),
              probe: probeTool({ callClass: "Lasting" }),
            },
            drafts: [],
          })
        ).pipe(Effect.provide(Redactor.layer([])))
      )
    );

    expect(fakeReviewerModel.doGenerateCalls).toEqual([]);
    expect(await approvalsOf(ownerId)).toMatchObject([
      { state: "draft" },
      { state: "draft" },
    ]);
  });
});
