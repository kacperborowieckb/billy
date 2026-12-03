import {
  abortAllDurableObjects,
  env,
  runDurableObjectAlarm,
  runInDurableObject,
} from "cloudflare:test";
import { Effect, Option } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { encodeApprovalOrigin } from "../src/approval/approval-origin.ts";
import { withdrawnNotice } from "../src/approval/approval-status.ts";
import { PendingApprovals } from "../src/approval/pending-approvals.ts";
import {
  makeProposalToolName,
  withdrawProposalToolName,
} from "../src/approval/proposal-tool-names.ts";
import { withdrawalRefusalMessages } from "../src/approval/withdraw-proposal-tool.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import type { Journal } from "../src/journal/journal.ts";
import { encodeServerQuestion } from "../src/mcp/mcp-server-question.ts";
import { modelAttempts } from "../src/model-gateway/model-call-policy.ts";
import { captureNoteToolName } from "../src/notes/capture-note-tool.ts";
import { closeOpenLoopToolName } from "../src/notes/close-open-loop-tool.ts";
import { listOpenLoopsToolName } from "../src/notes/list-open-loops-tool.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { proposalWithdrawalRule } from "../src/personal-agent/open-approvals-section.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import {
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

interface ApprovalRow extends Record<string, SqlStorageValue> {
  pending_approval_id: string;
  state: string;
  channel_message_id: string | null;
  selected_choice: number | null;
}

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

const inAgent = async <A, E>(
  ownerId: string,
  effect: Effect.Effect<A, E, Journal | PendingApprovals>
) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(effect)
  );

const rowsOf = async <Row extends Record<string, SqlStorageValue>>(
  ownerId: string,
  query: string,
  ...bindings: SqlStorageValue[]
) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql.exec<Row>(query, ...bindings).toArray()
  );

const approvalsOf = (ownerId: string) =>
  rowsOf<ApprovalRow>(
    ownerId,
    "SELECT * FROM pending_approvals ORDER BY position"
  );

const openLoopsOf = async (ownerId: string) => {
  const rows = await rowsOf<{ text: string; open_loop_state: string }>(
    ownerId,
    "SELECT text, open_loop_state FROM notes ORDER BY text"
  );
  return rows.map((row) => [row.text, row.open_loop_state]);
};

const journalKindsOf = async (ownerId: string) => {
  const rows = await rowsOf<{ kind: string }>(
    ownerId,
    "SELECT kind FROM journal_entries ORDER BY sequence"
  );
  return rows.map((row) => row.kind);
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

const noteIdOf = async (ownerId: string, text: string) => {
  const [note] = await rowsOf<{ note_id: string }>(
    ownerId,
    "SELECT note_id FROM notes WHERE text = ?",
    text
  );
  return note?.note_id ?? "";
};

const closeInput = (noteId: string) => ({ noteId, reason: "dropped" });

const withdrawCall = (pendingApprovalId: string) => ({
  callTool: withdrawProposalToolName,
  input: { pendingApprovalId },
});

const offeredTo = async (userId: number) => {
  const ownerId = await addOwner(userId);
  scriptModel([
    {
      callTool: captureNoteToolName,
      input: { text: "buy milk", openLoop: { kind: "task" } },
    },
    { say: "Kept." },
  ]);
  await say(userId, ownerId, "keep: buy milk");
  const noteId = await noteIdOf(ownerId, "buy milk");
  scriptModel([
    {
      callTool: makeProposalToolName,
      input: {
        choices: [
          {
            name: "Drop it",
            actions: [
              { tool: closeOpenLoopToolName, input: closeInput(noteId) },
            ],
          },
        ],
      },
    },
    { say: "The milk task is old." },
  ]);
  await say(userId, ownerId, "what is old?");
  const [proposal] = await approvalsOf(ownerId);
  return {
    ownerId,
    noteId,
    id: proposal?.pending_approval_id ?? "",
    messageId: Number(proposal?.channel_message_id),
  };
};

interface Tap {
  readonly userId: number;
  readonly id: string;
  readonly messageId: number;
}

const tap = ({ userId, id, messageId }: Tap) =>
  telegramWebhook(
    pressUpdate({ fromUserId: userId, data: `choose0:${id}`, messageId })
  );

const promptText = (call: number) =>
  JSON.stringify(fakeModel.doGenerateCalls.at(call)?.prompt);

const newestTurnContextOf = (call: number) =>
  promptText(call).split("[Turn context]").at(-1);

const withdrawOutputOf = () => {
  const prompt = fakeModel.doGenerateCalls.at(-1)?.prompt ?? [];
  return JSON.stringify(
    prompt
      .flatMap((message) => (message.role === "tool" ? message.content : []))
      .findLast(
        (part) =>
          part.type === "tool-result" &&
          part.toolName === withdrawProposalToolName
      )
  );
};

const shownWithdrawn = {
  text: 'Drop it:\n- Close the Open Loop of Note "buy milk" as dropped\nWithdrawn',
  reply_markup: { inline_keyboard: [] },
};

const multiTurnTimeout = { timeout: 30_000 };

beforeEach(() => {
  resetFakes();
});

describe("a withdrawal of a Proposal", multiTurnTimeout, () => {
  it("follows a text answer of the Owner, closes the buttons, and makes a later tap run nothing", async () => {
    const userId = 100_365;
    const { ownerId, noteId, id, messageId } = await offeredTo(userId);
    scriptModel([
      withdrawCall(id),
      { say: "Kept it open, and I took the button away." },
    ]);

    await say(userId, ownerId, "no, keep the milk one");
    const answeringPrompt = promptText(-2);
    scriptModel([{ say: "It is withdrawn." }]);
    await say(userId, ownerId, "what did you offer?");
    const laterPrompt = promptText(-1);
    const laterTurnContext = newestTurnContextOf(-1);
    const callsBeforeTap = fakeModel.doGenerateCalls.length;
    await tap({ userId, id, messageId });
    await idleInbox(ownerId);

    expect(answeringPrompt).toContain(
      JSON.stringify(proposalWithdrawalRule).slice(1, -1)
    );
    expect(answeringPrompt).toContain(`- ${id} (your Proposal)`);
    expect(await approvalsOf(ownerId)).toMatchObject([
      { state: "withdrawn", selected_choice: null },
    ]);
    expect(fakeTelegram.edits.at(0)?.body).toMatchObject(shownWithdrawn);
    expect(laterPrompt).toContain(`Proposal ${id} with`);
    expect(laterPrompt).toContain(": withdrawn");
    expect(laterTurnContext).not.toContain(id);
    expect(fakeTelegram.pressAnswers.at(-1)?.text).toBe(withdrawnNotice);
    expect(fakeTelegram.edits.at(-1)?.body).toMatchObject(shownWithdrawn);
    expect(fakeModel.doGenerateCalls).toHaveLength(callsBeforeTap);
    expect(await openLoopsOf(ownerId)).toEqual([["buy milk", "open"]]);
    expect(await journalKindsOf(ownerId)).toContain("ApprovalWithdrawn");
    expect(await journalKindsOf(ownerId)).not.toContain("ApprovalAnswered");
    expect(await journalKindsOf(ownerId)).not.toContain("ApprovalRun");
    expect(await rowsOf(ownerId, "SELECT * FROM proposal_action_runs")).toEqual(
      []
    );
    expect(await noteIdOf(ownerId, "buy milk")).toBe(noteId);
  });

  it("lets Billy do what the Owner asked and then withdraw", async () => {
    const userId = 100_366;
    const { ownerId, noteId, id } = await offeredTo(userId);
    scriptModel([
      { callTool: closeOpenLoopToolName, input: { noteId, reason: "done" } },
      withdrawCall(id),
      { say: "Closed it as done." },
    ]);

    await say(userId, ownerId, "I bought it, close it as done");

    expect(await openLoopsOf(ownerId)).toEqual([["buy milk", "closed"]]);
    expect(await approvalsOf(ownerId)).toMatchObject([{ state: "withdrawn" }]);
  });

  it("stays done, shows on the message, and is stored when the model call after it fails", async () => {
    const userId = 100_367;
    const { ownerId, id } = await offeredTo(userId);
    scriptModel([
      withdrawCall(id),
      ...Array.from({ length: modelAttempts }, () => ({ error: "down" })),
    ]);

    await say(userId, ownerId, "forget that offer");

    expect(await approvalsOf(ownerId)).toMatchObject([{ state: "withdrawn" }]);
    expect(fakeTelegram.edits.at(-1)?.body).toMatchObject(shownWithdrawn);
    expect(await conversationOf(ownerId)).toContain(": withdrawn");
  });

  it("shows on the message after a reset before the edit of the last model step", async () => {
    const userId = 100_375;
    const { ownerId, id } = await offeredTo(userId);
    scriptModel([
      ...Array.from({ length: defaultBehaviorConfig.maxToolSteps - 1 }, () => ({
        callTool: listOpenLoopsToolName,
        input: {},
      })),
      withdrawCall(id),
    ]);
    const releaseEdit = fakeTelegram.holdEdits();
    await telegramWebhook(
      textUpdate({ fromUserId: userId, text: "keep it", messageId: 902 })
    );
    await vi.waitFor(() => expect(fakeTelegram.edits).toHaveLength(1), {
      timeout: 10_000,
    });

    await abortAllDurableObjects();
    releaseEdit();
    await runDurableObjectAlarm(await agentOf(ownerId));
    await idleInbox(ownerId);

    expect(fakeTelegram.edits.length).toBeGreaterThan(1);
    expect(fakeTelegram.edits.at(-1)?.body).toMatchObject(shownWithdrawn);
    expect(await conversationOf(ownerId)).toContain(": withdrawn");
  });

  it("runs nothing for a tap that arrives while the withdrawing Turn runs", async () => {
    const userId = 100_368;
    const { ownerId, id, messageId } = await offeredTo(userId);
    scriptModel([withdrawCall(id), { say: "Withdrawn." }]);
    const release = holdModel(fakeModel.doGenerateCalls.length + 1);

    await telegramWebhook(
      textUpdate({ fromUserId: userId, text: "keep it", messageId: 901 })
    );
    await vi.waitFor(
      async () =>
        expect(await approvalsOf(ownerId)).toMatchObject([
          { state: "withdrawn" },
        ]),
      { timeout: 10_000 }
    );
    await tap({ userId, id, messageId });
    release();
    await idleInbox(ownerId);

    expect(fakeTelegram.pressAnswers.at(-1)?.text).toBe(withdrawnNotice);
    expect(await openLoopsOf(ownerId)).toEqual([["buy milk", "open"]]);
  });

  it("changes nothing after a tap and tells the model so", async () => {
    const userId = 100_369;
    const { ownerId, id, messageId } = await offeredTo(userId);
    scriptModel([{ say: "Dropped." }]);
    await tap({ userId, id, messageId });
    await idleInbox(ownerId);
    scriptModel([withdrawCall(id), { say: "You already tapped it." }]);

    await say(userId, ownerId, "take that offer back");

    expect(withdrawOutputOf()).toContain(
      JSON.stringify(withdrawalRefusalMessages.answered).slice(1, -1)
    );
    expect(await approvalsOf(ownerId)).toMatchObject([{ state: "executed" }]);
    expect(await journalKindsOf(ownerId)).not.toContain("ApprovalWithdrawn");
  });

  it.each([
    { name: "the tap first", userId: 8845, withdrawFirst: false },
    { name: "the withdrawal first", userId: 8846, withdrawFirst: true },
  ])(
    "ends a race with a tap in exactly one of the two, $name",
    async ({ userId, withdrawFirst }) => {
      const { ownerId, id } = await offeredTo(userId);

      const results = await inAgent(
        ownerId,
        Effect.gen(function* raceEffect() {
          const store = yield* PendingApprovals;
          const answer = store.answerPending({
            eventId: "race-answer",
            pendingApprovalId: id,
            kind: "choice_proposal",
            answer: "choose",
            runsCalls: true,
            selectedChoice: 0,
          });
          const withdrawal = store
            .withdraw({ eventId: "race-withdrawal", pendingApprovalId: id })
            .pipe(Effect.map(Option.isNone));
          return yield* Effect.all(
            withdrawFirst ? [withdrawal, answer] : [answer, withdrawal],
            { concurrency: "unbounded" }
          );
        })
      );

      expect(results.filter(Boolean)).toHaveLength(1);
      const kinds = await journalKindsOf(ownerId);
      expect(
        kinds.filter(
          (kind) => kind === "ApprovalAnswered" || kind === "ApprovalWithdrawn"
        )
      ).toHaveLength(1);
    }
  );

  it.each<{
    name: string;
    userId: number;
    change: string;
    bindings: SqlStorageValue[];
    refusal: keyof typeof withdrawalRefusalMessages | undefined;
    state: string;
  }>([
    {
      name: "an Approval of the gate",
      userId: 8847,
      change:
        "kind = 'approval', proposal = NULL, tool_name = 'set_schedule', frozen_input = '{}', summary = 'Set'",
      bindings: [],
      refusal: "not_an_open_proposal",
      state: "pending",
    },
    {
      name: "a Server Question",
      userId: 8848,
      change:
        "kind = 'server_question', proposal = NULL, tool_name = 'call_mcp_tool', frozen_input = '{}', summary = 'Ask', server_question = ?",
      bindings: [
        encodeServerQuestion({
          catalogId: "service",
          tool: "delete",
          serviceName: "Service",
          form: {
            inputKey: "confirm",
            message: "Sure?",
            field: "confirm",
            choices: [{ label: "Yes", value: true }],
          },
          sentArguments: {},
          round: 1,
        }),
      ],
      refusal: "not_an_open_proposal",
      state: "pending",
    },
    {
      name: "a gate Approval of the reply Turn after a Side Session Proposal",
      userId: 8849,
      change:
        "kind = 'approval', proposal = NULL, tool_name = 'set_schedule', frozen_input = '{}', summary = 'Set', origin = ?",
      bindings: [
        encodeApprovalOrigin({
          _tag: "SideSessionRun",
          runEventId: "an-earlier-run",
        }),
      ],
      refusal: "not_an_open_proposal",
      state: "pending",
    },
    {
      name: "a draft",
      userId: 100_370,
      change: "state = 'draft', channel_message_id = NULL",
      bindings: [],
      refusal: "not_an_open_proposal",
      state: "draft",
    },
    {
      name: "an expired Proposal",
      userId: 100_371,
      change: "expires_at = '2020-01-01T00:00:00.000Z'",
      bindings: [],
      refusal: "expired",
      state: "pending",
    },
    {
      name: "a rejected Proposal",
      userId: 100_372,
      change: "state = 'rejected'",
      bindings: [],
      refusal: "answered",
      state: "rejected",
    },
    {
      name: "a withdrawn Proposal",
      userId: 100_373,
      change: "state = 'withdrawn'",
      bindings: [],
      refusal: "withdrawn",
      state: "withdrawn",
    },
  ])(
    "is refused for $name",
    async ({ userId, change, bindings, refusal, state }) => {
      const { ownerId, id } = await offeredTo(userId);
      await rowsOf(
        ownerId,
        `UPDATE pending_approvals SET ${change}`,
        ...bindings
      );

      const result = await inAgent(
        ownerId,
        PendingApprovals.pipe(
          Effect.flatMap((store) =>
            store.withdraw({ eventId: "refused", pendingApprovalId: id })
          )
        )
      );

      expect(result).toEqual(Option.fromNullishOr(refusal));
      expect(await approvalsOf(ownerId)).toMatchObject([{ state }]);
      expect(await journalKindsOf(ownerId)).not.toContain("ApprovalWithdrawn");
    }
  );

  it("is accepted for the Proposal of a Side Session run and records no Outcome", async () => {
    const userId = 100_374;
    const { ownerId, id } = await offeredTo(userId);
    await rowsOf(
      ownerId,
      "UPDATE pending_approvals SET kind = 'approval', proposal = NULL, tool_name = 'call_mcp_tool', frozen_input = '{}', summary = 'Create', origin = ?, turn_event_id = 'a-run'",
      encodeApprovalOrigin({
        _tag: "SideSessionRun",
        runEventId: "a-run",
        proactiveMessageEventId: "a-run",
      })
    );
    scriptModel([{ say: "It waits." }]);
    await say(userId, ownerId, "what waits?");
    const prompt = promptText(-1);
    const kindsBefore = await journalKindsOf(ownerId);

    const result = await inAgent(
      ownerId,
      PendingApprovals.pipe(
        Effect.flatMap((store) =>
          store.withdraw({ eventId: "withdrawing", pendingApprovalId: id })
        )
      )
    );

    expect(prompt).toContain(`- ${id} (your Proposal, call_mcp_tool): Create`);
    expect(result).toEqual(Option.none());
    const kindsAfter = await journalKindsOf(ownerId);
    expect(kindsAfter.slice(kindsBefore.length)).toEqual(["ApprovalWithdrawn"]);
  });
});

describe(
  "code withdraws what a direct change of the same record made stale",
  multiTurnTimeout,
  () => {
    it("withdraws the Proposal when the Turn closes the same Open Loop and the model does not withdraw", async () => {
      const userId = 100_380;
      const { ownerId, noteId, id, messageId } = await offeredTo(userId);
      scriptModel([
        { callTool: closeOpenLoopToolName, input: { noteId, reason: "done" } },
        { say: "Closed it as done." },
      ]);

      await say(userId, ownerId, "I bought it, close it as done");
      await tap({ userId, id, messageId });
      await idleInbox(ownerId);

      expect(await approvalsOf(ownerId)).toMatchObject([
        { state: "withdrawn" },
      ]);
      expect(fakeTelegram.edits.at(0)?.body).toMatchObject(shownWithdrawn);
      expect(fakeTelegram.pressAnswers.at(-1)?.text).toBe(withdrawnNotice);
      expect(await journalKindsOf(ownerId)).toContain("ApprovalWithdrawn");
      expect(
        await rowsOf(ownerId, "SELECT * FROM proposal_action_runs")
      ).toEqual([]);
    });

    it("keeps the Proposal open when the Turn changes another record", async () => {
      const userId = 100_381;
      const { ownerId, id } = await offeredTo(userId);
      scriptModel([
        {
          callTool: captureNoteToolName,
          input: { text: "call Ana", openLoop: { kind: "task" } },
        },
        { say: "Kept." },
      ]);
      await say(userId, ownerId, "keep: call Ana");
      const otherId = await noteIdOf(ownerId, "call Ana");
      scriptModel([
        {
          callTool: closeOpenLoopToolName,
          input: { noteId: otherId, reason: "done" },
        },
        { say: "Closed the other one." },
      ]);

      await say(userId, ownerId, "I called Ana");

      expect(await approvalsOf(ownerId)).toMatchObject([
        { pending_approval_id: id, state: "pending" },
      ]);
      expect(await journalKindsOf(ownerId)).not.toContain("ApprovalWithdrawn");
    });

    it("keeps the Proposal open when the same record is only read", async () => {
      const userId = 100_382;
      const { ownerId, id } = await offeredTo(userId);
      scriptModel([
        { callTool: listOpenLoopsToolName, input: {} },
        { say: "One task is open." },
      ]);

      await say(userId, ownerId, "what is open?");

      expect(await approvalsOf(ownerId)).toMatchObject([
        { pending_approval_id: id, state: "pending" },
      ]);
    });
  }
);
