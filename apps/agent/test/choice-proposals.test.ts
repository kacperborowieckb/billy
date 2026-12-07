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
import { PendingApprovals } from "../src/approval/pending-approvals.ts";
import { removedChoiceNoticeOf } from "../src/approval/proposal-review.ts";
import { makeProposalToolName } from "../src/approval/proposal-tool-names.ts";
import {
  maxActionsPerChoice,
  ProposalOfferSchema,
} from "../src/approval/proposal.ts";
import type { RiskClass } from "../src/approval/risk-class.ts";
import { ReviewRequestSchema } from "../src/auto-review/review-request.ts";
import {
  refusedByReviewReason,
  reviewStoppedNotice,
} from "../src/auto-review/turn-review.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import {
  agentTool,
  effectInputSchema,
} from "../src/model-gateway/agent-tool.ts";
import { modelAttempts } from "../src/model-gateway/model-call-policy.ts";
import { alwaysAskReview } from "../src/model-gateway/tool-approval.ts";
import type {
  CallReview,
  ReviewedCall,
} from "../src/model-gateway/tool-approval.ts";
import { captureNoteToolName } from "../src/notes/capture-note-tool.ts";
import { closeOpenLoopToolName } from "../src/notes/close-open-loop-tool.ts";
import {
  markUntrustedContent,
  untrustedContentOpening,
} from "../src/notes/note.ts";
import { updateNoteToolName } from "../src/notes/update-note-tool.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import {
  failedApprovedCallMessage,
  unrunActionsOpening,
} from "../src/personal-agent/approval-result-turn.ts";
import { answerApprovalRequests } from "../src/personal-agent/approval-step.ts";
import { changedTargetReason } from "../src/personal-agent/changed-targets.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { staySilentToolName } from "../src/personal-agent/stay-silent-tool.ts";
import { Redactor } from "../src/tracing/redactor.ts";
import { searchWebToolName } from "../src/web-search/web-search-names.ts";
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
          channel: "telegram",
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
          tools: {},
          callReview: alwaysAskReview,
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

  it("gives its Proposal the shortest expiry of the tools of all actions of its Choices", async () => {
    const ownerId = await addOwner(8825);

    await probeChoicesDraftOf(ownerId, [
      [
        { riskClass: "change" },
        { riskClass: "change", approvalExpiryMillis: 2 * hourMillis },
      ],
      [
        { riskClass: "change", approvalExpiryMillis: 48 * hourMillis },
        { riskClass: "change", approvalExpiryMillis: hourMillis },
      ],
    ]);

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
              tool: closeOpenLoopToolName,
              input: { noteId, reason: "done" },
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
            tool: closeOpenLoopToolName,
            input: { noteId: noteB, reason: "done" },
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
            tool: updateNoteToolName,
            input: { noteId, text: "task a, no longer needed" },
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
              toolName: closeOpenLoopToolName,
              frozenInput: { noteId, reason: "dropped" },
              summary: 'Close the Open Loop of Note "buy milk" as dropped',
              riskClass: "change",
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

  it("runs nothing after the Proposal expired", async () => {
    const { ownerId, proposal } = await offeredTo(8804);
    await rowsOf(
      ownerId,
      "UPDATE pending_approvals SET expires_at = '2020-01-01T00:00:00.000Z'"
    );

    await tap({ userId: 8804, ownerId, proposal });

    expect(fakeTelegram.pressAnswers.at(-1)?.text).toBe(expiredNotice);
    expect(await openLoopsOf(ownerId)).toEqual([["buy milk", "open"]]);
    expect(await actionRunsOf(ownerId)).toEqual([]);
  });

  it("ignores a tap on a Choice that the Proposal does not have", async () => {
    const { ownerId, proposal } = await offeredTo(8805);

    await tap({ userId: 8805, ownerId, proposal, choice: 1 });

    expect(await openLoopsOf(ownerId)).toEqual([["buy milk", "open"]]);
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
    const secret = env.AI_GATEWAY_TOKEN;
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
            tool: closeOpenLoopToolName,
            input: { noteId },
          }),
        ],
        'The input of the close_open_loop action is wrong. SchemaError(Missing key\n  at ["reason"])',
      ],
      [
        [
          choice("A", {
            tool: closeOpenLoopToolName,
            input: { noteId, reason: "done", because: "old" },
          }),
        ],
        "Its form has no field named because.",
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
    expect(await openLoopsOf(ownerId)).toEqual([
      ["first", "closed"],
      ["third", "open"],
    ]);
    expect(lastPromptText()).toContain(`${id}.0`);
    expect(lastPromptText()).toContain(`${id}.1`);
    expect(lastPromptText()).not.toContain(`${id}.2`);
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

const reviewRequestsSent = () =>
  fakeReviewerModel.doGenerateCalls.map(({ prompt }) => {
    const content = prompt.find((message) => message.role === "user")?.content;
    const text = Array.isArray(content)
      ? content.map((part) => (part.type === "text" ? part.text : "")).join("")
      : "";
    return Schema.decodeUnknownSync(Schema.fromJsonString(ReviewRequestSchema))(
      text
    );
  });

const offeredNamesOf = ({ proposal }: ProposalRow) =>
  Schema.decodeUnknownSync(Schema.fromJsonString(ProposalOfferSchema))(
    proposal
  ).choices.map(({ name }) => name);

const allow = { answer: "allow" } as const;

const refuse = (reason: string) => ({ answer: "refuse", reason }) as const;

const ask = (reason: string) => ({ answer: "ask", reason }) as const;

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

const offeredWithTwoActionsFirst = async (
  userId: number,
  reviews: readonly ScriptedReview[]
) => {
  const { ownerId, noteIds } = await untrustedOwnerWithTasks(
    userId,
    "buy milk",
    "call Ana",
    "pay rent"
  );
  const [milk = "", call = "", rent = ""] = noteIds;
  scriptReviewer(reviews);
  scriptModel([
    offerMenu(
      choice("Drop two", closeAction(milk), closeAction(call)),
      choice("Drop rent", closeAction(rent)),
      choice("Keep all")
    ),
    { say: "These are old." },
  ]);
  await say(userId, ownerId, "what is old?");
  return { ownerId };
};

const reviewedButtonNames = () =>
  reviewRequestsSent().map(({ plannedCall }) => plannedCall.buttonName);

describe(
  "Auto-review of a Proposal in an untrusted Turn",
  multiTurnTimeout,
  () => {
    it("reviews each action with the marked name of its Choice, and nothing else that the model or a tool wrote", async () => {
      const { noteIds } = await offeredAfterOutsideText(
        8850,
        [allow, allow],
        "buy milk",
        "call Ana"
      );

      const requests = reviewRequestsSent();
      expect(requests.map(({ plannedCall }) => plannedCall)).toEqual(
        noteIds.map((noteId, index) => ({
          tool: closeOpenLoopToolName,
          input: { noteId, reason: "dropped" },
          buttonName: markUntrustedContent(`Drop ${taskTexts[index]}`),
        }))
      );
      const sent = JSON.stringify(requests);
      expect(sent).not.toContain("FORWARDED-ONLY-TEXT");
      expect(sent).not.toContain("I read it.");
      expect(sent).not.toContain("Close the Open Loop of Note");
      expect(
        sent.split(JSON.stringify(untrustedContentOpening).slice(1, -1))
      ).toHaveLength(3);
    });

    it("stores each allowed Choice and runs nothing before the tap", async () => {
      const userId = 8851;
      const { ownerId } = await offeredAfterOutsideText(
        userId,
        [allow],
        "buy milk"
      );

      const [proposal] = (await approvalsOf(ownerId)) as ProposalRow[];
      expect(proposal).toMatchObject({
        state: "pending",
        trust_level: "untrusted",
        reviewer_reason: null,
      });
      expect(await openLoopsOf(ownerId)).toEqual([["buy milk", "open"]]);
      expect(await journalOf(ownerId, "AutoReviewed")).toMatchObject([
        { toolName: closeOpenLoopToolName, answer: "allow" },
      ]);

      scriptModel([{ say: "Dropped." }]);
      await tap({ userId, ownerId, proposal: proposal as ProposalRow });

      expect(await openLoopsOf(ownerId)).toEqual([["buy milk", "closed"]]);
    });

    it("removes a refused Choice, gives the model the reason, and offers the others", async () => {
      const { ownerId } = await offeredAfterOutsideText(
        8852,
        [refuse("Not what the name says."), allow],
        "buy milk",
        "call Ana"
      );

      const [proposal] = (await approvalsOf(ownerId)) as ProposalRow[];
      expect(offeredNamesOf(proposal as ProposalRow)).toEqual([
        "Drop call Ana",
        "Keep all",
      ]);
      expect(fakeTelegram.sent.at(-1)?.body.text).not.toContain("buy milk");
      expect(proposalOutputOf()).toContain(
        JSON.stringify(
          removedChoiceNoticeOf(
            "Drop buy milk",
            refusedByReviewReason("Not what the name says.")
          )
        ).slice(1, -1)
      );
    });

    it("stores nothing when no Choice with an action stays", async () => {
      const { ownerId } = await offeredAfterOutsideText(
        8853,
        [refuse("No.")],
        "buy milk"
      );

      expect(await approvalsOf(ownerId)).toEqual([]);
      expect(proposalOutputOf()).toContain("No Proposal was made");
      expect(fakeTelegram.sent.at(-1)?.body.text).toBe("These are old.");
    });

    it("keeps the reason of each ask with the name of its Choice on the message", async () => {
      const { ownerId } = await offeredAfterOutsideText(
        8854,
        [ask("You did not ask for this."), ask("You asked to keep it.")],
        "buy milk",
        "call Ana"
      );

      const reason =
        '"Drop buy milk": You did not ask for this.\n"Drop call Ana": You asked to keep it.';
      expect(await approvalsOf(ownerId)).toMatchObject([
        { state: "pending", reviewer_reason: reason },
      ]);
      expect(fakeTelegram.sent.at(-1)?.body.text).toContain(
        `\nWhy this asks: ${reason}`
      );
      expect(await conversationOf(ownerId)).not.toContain(
        "You asked to keep it."
      );
    });

    it.each([
      {
        name: "first",
        userId: 8860,
        reviews: [refuse("No."), allow],
        reviewed: ["Drop two", "Drop rent"],
      },
      {
        name: "second",
        userId: 8861,
        reviews: [allow, refuse("No."), allow],
        reviewed: ["Drop two", "Drop two", "Drop rent"],
      },
    ])(
      "removes a Choice with several actions when the reviewer refuses its $name action",
      async ({ userId, reviews, reviewed }) => {
        const { ownerId } = await offeredWithTwoActionsFirst(userId, reviews);

        const [proposal] = (await approvalsOf(ownerId)) as ProposalRow[];
        expect(reviewedButtonNames()).toEqual(
          reviewed.map(markUntrustedContent)
        );
        expect(offeredNamesOf(proposal as ProposalRow)).toEqual([
          "Drop rent",
          "Keep all",
        ]);
        expect(await journalOf(ownerId, "OpenLoopClosed")).toEqual([]);
      }
    );

    it("keeps the reasons of the actions of one Choice in one line", async () => {
      const { ownerId } = await offeredWithTwoActionsFirst(8862, [
        ask("Not the milk."),
        ask("Not the call."),
        allow,
      ]);

      expect(await approvalsOf(ownerId)).toMatchObject([
        { reviewer_reason: '"Drop two": Not the milk. Not the call.' },
      ]);
    });

    it.each<{ name: string; userId: number; review: ScriptedReview }>([
      { name: "a failed review", userId: 8855, review: { error: "down" } },
      { name: "an invalid answer", userId: 8856, review: { text: "sure" } },
    ])("offers the Choice for $name", async ({ userId, review }) => {
      const { ownerId } = await offeredAfterOutsideText(
        userId,
        [review, review, review],
        "buy milk"
      );

      expect(await approvalsOf(ownerId)).toMatchObject([
        { state: "pending", reviewer_reason: null },
      ]);
      expect(await journalOf(ownerId, "AutoReviewed")).toMatchObject([
        { answer: "ask" },
      ]);
      expect(await openLoopsOf(ownerId)).toEqual([["buy milk", "open"]]);
    });

    it("stores nothing and stops the Turn when the refusals reach the limit", async () => {
      const limit = defaultBehaviorConfig.autoReviewMaxRefusals;
      const { ownerId } = await offeredAfterOutsideText(
        8857,
        Array.from({ length: limit }, () => refuse("No.")),
        ...taskTexts
      );

      expect(fakeReviewerModel.doGenerateCalls).toHaveLength(limit);
      expect(await approvalsOf(ownerId)).toEqual([]);
      expect(fakeTelegram.sent.at(-1)?.body.text).toBe(reviewStoppedNotice);
    });

    it("reviews a Proposal of the model step that first read text from outside", async () => {
      const userId = 8858;
      const ownerId = await ownerWithTasks(userId, "buy milk");
      const noteId = await noteIdOf(ownerId, "buy milk");
      scriptReviewer([refuse("No.")]);
      scriptModel([
        {
          callTools: [
            { tool: searchWebToolName, input: { query: "milk" } },
            {
              tool: makeProposalToolName,
              input: offer("Drop it", noteId).input,
            },
          ],
        },
        { say: "No offer." },
      ]);

      await say(userId, ownerId, "what is old?");

      expect(fakeReviewerModel.doGenerateCalls).toHaveLength(1);
      expect(await approvalsOf(ownerId)).toEqual([]);
    });

    it("reviews each action of a Proposal of a run that can only propose", async () => {
      const ownerId = await addOwner(8859);
      const reviewedCalls: ReviewedCall[] = [];
      const callReview: CallReview = {
        ...alwaysAskReview,
        verdictOf: (call) =>
          Effect.sync(() => {
            reviewedCalls.push(call);
            return { _tag: "Allow" } as const;
          }),
      };

      await runInDurableObject(await agentOf(ownerId), (instance) =>
        instance.runtime.runPromise(
          answerApprovalRequests(
            {
              asking: {
                _tag: "Propose",
                origin: { _tag: "SideSessionRun", runEventId: "run" },
                expiryMillis: hourMillis,
                maxProposals: 3,
              },
              turnEventId: "run",
              trustLevel: "untrusted",
              sourceConnections: [],
              tools: {
                [makeProposalToolName]: makeProposalTool({
                  probe: probeTool({ riskClass: "change" }),
                }),
              },
              callReview,
              earlierDrafts: [],
            },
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
            ]
          ).pipe(Effect.provide(Redactor.layer([])))
        )
      );

      expect(reviewedCalls).toEqual([
        {
          toolCallId: "call-offer",
          toolName: "probe",
          input: {},
          buttonName: "Do it",
        },
      ]);
      expect(await approvalsOf(ownerId)).toMatchObject([{ state: "draft" }]);
    });
  }
);
