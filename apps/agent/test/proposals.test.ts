import { runInDurableObject } from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { textResult } from "../control/fake-mcp-options.ts";
import {
  encodeApprovalOrigin,
  ownerMessageBurstOrigin,
} from "../src/approval/approval-origin.ts";
import { proposalLimitRefusal } from "../src/approval/draft-approval.ts";
import {
  refusedByReviewReason,
  reviewStoppedNotice,
} from "../src/auto-review/turn-review.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import { captureNoteToolName } from "../src/notes/capture-note-tool.ts";
import { closeOpenLoopToolName } from "../src/notes/close-open-loop-tool.ts";
import { listOpenLoopsToolName } from "../src/notes/list-open-loops-tool.ts";
import { staySilentToolName } from "../src/personal-agent/stay-silent-tool.ts";
import { Schedules } from "../src/schedule/schedules.ts";
import {
  fakeMcpServer,
  fakeModel,
  fakeReviewerModel,
  fakeTelegram,
  resetFakes,
  scriptModel,
  scriptReviewer,
} from "./fakes.ts";
import type { ModelPrompt, ScriptedReview } from "./fakes.ts";
import {
  agentOf,
  approvalsOf,
  buttonsOf,
  mcpCallOf,
  ownerWithConnection,
  pendingProposals,
  press,
  pressApprove,
  say,
  statesOf,
  toolOutputOf,
  waitForSentAfter,
} from "./mcp-approval-flow.ts";
import type { ProposalRow } from "./mcp-approval-flow.ts";
import { choice, offerOf } from "./proposal-offers.ts";
import { withReceipt } from "./receipt-lines.ts";

const taskPrompt = "Tidy up my pages";

const createPage = (title: string) =>
  mcpCallOf(testMcpCatalogId, "create_page", { title });

const renamePage = mcpCallOf(testMcpCatalogId, "rename_page", {
  id: "1",
  title: "Plan",
});

const asScriptedCall = ({ callTool, input }: ReturnType<typeof mcpCallOf>) => ({
  tool: callTool,
  input,
});

const scheduledRunEventIdOf = async (ownerId: string) => {
  const row = await runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql
      .exec<{ event_id: string }>(
        "SELECT event_id FROM inbox_events WHERE kind = 'ScheduleFired'"
      )
      .one()
  );
  return row.event_id;
};

const fireScheduledTask = async (ownerId: string) => {
  await runInDurableObject(await agentOf(ownerId), async (instance) => {
    await instance.runtime.runPromise(
      Effect.gen(function* seedEffect() {
        const schedules = yield* Schedules;
        const now = yield* DateTime.now;
        yield* schedules.set({
          action: { _tag: "RunPrompt", prompt: taskPrompt },
          setBy: "owner",
          dueAt: DateTime.subtract(now, { seconds: 5 }),
          sourceEventId: "seed-proposal",
        });
      })
    );
    await instance.fireDueSchedules();
  });
};

const greetedOwner = async (userId: number) => {
  const ownerId = await ownerWithConnection(userId);
  scriptModel([{ say: "Hello." }]);
  await say(userId, "hello from the main chat", 0);
  return ownerId;
};

const runTaskWith = async (
  userId: number,
  script: Parameters<typeof scriptModel>[0],
  messages = 2
) => {
  const ownerId = await greetedOwner(userId);
  scriptModel(script);
  const sentBefore = fakeTelegram.sent.length;
  await fireScheduledTask(ownerId);
  await waitForSentAfter(sentBefore, messages);
  return ownerId;
};

const noteRowsOf = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql
      .exec<{ note_id: string; open_loop_state: string }>(
        "SELECT note_id, open_loop_state FROM notes"
      )
      .toArray()
  );

const onlyNoteIdOf = async (ownerId: string) => {
  const rows = await noteRowsOf(ownerId);
  expect(rows).toHaveLength(1);
  return rows[0]?.note_id ?? "";
};

const openLoopStatesOf = async (ownerId: string) => {
  const rows = await noteRowsOf(ownerId);
  return rows.map((row) => row.open_loop_state);
};

const settledRunEvents = (ownerId: string, state: "done" | "failed") =>
  vi.waitFor(
    async () => {
      const rows = await runInDurableObject(
        await agentOf(ownerId),
        (_, durableState) =>
          durableState.storage.sql
            .exec(
              "SELECT event_id FROM inbox_events WHERE kind = 'ScheduleFired' AND state = ?",
              state
            )
            .toArray()
      );
      expect(rows).toHaveLength(1);
    },
    { timeout: 10_000 }
  );

const writeBacksOf = async (ownerId: string) => {
  const rows = await runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql
      .exec<{ trust_level: string; message: string }>(
        "SELECT trust_level, message FROM conversation_messages WHERE kind = 'write_back'"
      )
      .toArray()
  );
  return rows.map(({ trust_level, message }) => ({
    trustLevel: trust_level,
    content: (JSON.parse(message) as { readonly content: string }).content,
  }));
};

const assistantTextsOf = (prompt: ModelPrompt) =>
  prompt.flatMap((message) =>
    message.role === "assistant"
      ? message.content.flatMap((part) =>
          part.type === "text" ? [part.text] : []
        )
      : []
  );

beforeEach(() => {
  resetFakes();
});

const multiTurnTimeout = { timeout: 30_000 };

describe("a Proposal of an owner Scheduled Task run", multiTurnTimeout, () => {
  it.each([
    { name: "a change call", userId: 9390, call: renamePage },
    {
      name: "a needsApproval call",
      userId: 9391,
      call: createPage("Plan"),
    },
  ])(
    "is drafted for $name, with the buttons on the message of the run and no write before the tap",
    async ({ userId, call }) => {
      const ownerId = await runTaskWith(userId, [
        call,
        { say: "I can do it, tap Approve." },
      ]);

      const [proposal] = await pendingProposals(ownerId, 1);

      expect(fakeMcpServer.calls).toEqual([]);
      expect(fakeReviewerModel.doGenerateCalls).toEqual([]);
      expect(proposal?.trust_level).toBe("owner");
      expect(proposal?.origin).toBe(
        encodeApprovalOrigin({
          _tag: "SideSessionRun",
          runEventId: await scheduledRunEventIdOf(ownerId),
        })
      );
      expect(proposal?.origin).not.toBe(
        encodeApprovalOrigin(ownerMessageBurstOrigin)
      );
      const [reply, request] = fakeTelegram.sent.slice(-2);
      expect(reply?.body.text).toBe("I can do it, tap Approve.");
      expect(reply?.body.reply_markup).toBeUndefined();
      expect(request?.body.text).toContain(proposal?.summary);
      expect(request?.body.reply_markup?.inline_keyboard).toEqual([
        buttonsOf(proposal as ProposalRow),
      ]);
    }
  );

  it("runs the stored call once after Approve, and the reply Turn reports the result in the main conversation", async () => {
    fakeMcpServer.answerWith(() => textResult("Page created"));
    const ownerId = await runTaskWith(9392, [
      createPage("Plan"),
      { say: "I can create it, tap Approve." },
    ]);
    const [proposal] = await pendingProposals(ownerId, 1);
    scriptModel([{ say: "The page is there." }]);
    const sentBefore = fakeTelegram.sent.length;

    await pressApprove(9392, proposal as ProposalRow);
    await waitForSentAfter(sentBefore);
    await pressApprove(9392, proposal as ProposalRow);
    await vi.waitFor(async () => {
      const rows = await runInDurableObject(
        await agentOf(ownerId),
        (_, state) =>
          state.storage.sql
            .exec(
              "SELECT event_id FROM inbox_events WHERE kind = 'ApprovalAnswered' AND state = 'done'"
            )
            .toArray()
      );
      expect(rows).toHaveLength(2);
    });

    expect(fakeMcpServer.calls).toEqual([
      { tool: "create_page", arguments: { title: "Plan" } },
    ]);
    expect(await statesOf(ownerId)).toEqual(["executed"]);
    expect(fakeTelegram.sent).toHaveLength(sentBefore + 1);
    expect(fakeTelegram.sent.at(-1)?.body.text).toBe("The page is there.");
    const prompt = JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt);
    expect(prompt).toContain("hello from the main chat");
    expect(prompt).toContain("Page created");
  });

  it("runs nothing after Reject, also when the Owner then taps Approve", async () => {
    const ownerId = await runTaskWith(9393, [
      createPage("Plan"),
      { say: "I can create it, tap Approve." },
    ]);
    const [proposal] = await pendingProposals(ownerId, 1);

    await press(
      9393,
      `reject:${proposal?.pending_approval_id}`,
      Number(proposal?.channel_message_id)
    );
    await vi.waitFor(async () =>
      expect(await statesOf(ownerId)).toEqual(["rejected"])
    );
    await pressApprove(9393, proposal as ProposalRow);
    await vi.waitFor(async () => {
      const rows = await runInDurableObject(
        await agentOf(ownerId),
        (_, state) =>
          state.storage.sql
            .exec(
              "SELECT event_id FROM inbox_events WHERE kind = 'ApprovalAnswered' AND state = 'done'"
            )
            .toArray()
      );
      expect(rows).toHaveLength(2);
    });

    expect(await statesOf(ownerId)).toEqual(["rejected"]);
    expect(fakeMcpServer.calls).toEqual([]);
  });

  it.each([
    {
      name: "one model step",
      userId: 9394,
      calls: [
        {
          callTools: ["One", "Two", "Three", "Four"].map((title) =>
            asScriptedCall(createPage(title))
          ),
        },
      ],
    },
    {
      name: "separate model steps",
      userId: 9395,
      calls: ["One", "Two", "Three", "Four"].map((title) => createPage(title)),
    },
  ])(
    "refuses a Proposal over the limit with the reason that code writes, for calls of $name",
    async ({ userId, calls }) => {
      const ownerId = await runTaskWith(userId, [
        ...calls,
        { say: "Three changes wait for you." },
      ]);

      const proposals = await pendingProposals(
        ownerId,
        defaultBehaviorConfig.maxProposalsPerRun
      );

      expect(proposals.map((row) => row.summary).join(" ")).not.toContain(
        "Four"
      );
      expect(toolOutputOf()).toContain(
        proposalLimitRefusal(defaultBehaviorConfig.maxProposalsPerRun)
      );
      expect(fakeMcpServer.calls).toEqual([]);
    }
  );

  it("cannot end in silence after a Proposal", async () => {
    const ownerId = await runTaskWith(9396, [
      createPage("Plan"),
      { callTool: staySilentToolName, input: {} },
      { say: "I can create it, tap Approve." },
    ]);

    const [proposal] = await pendingProposals(ownerId, 1);

    expect(fakeTelegram.sent.at(-2)?.body.text).toBe(
      "I can create it, tap Approve."
    );
    expect(
      fakeTelegram.sent.at(-1)?.body.reply_markup?.inline_keyboard
    ).toEqual([buttonsOf(proposal as ProposalRow)]);
  });

  it("leaves no Pending Approval when the send fails", async () => {
    const ownerId = await greetedOwner(9397);
    scriptModel([createPage("Plan"), { say: "I can create it." }]);
    fakeTelegram.answerWith("refuse");

    await fireScheduledTask(ownerId);
    await settledRunEvents(ownerId, "failed");

    expect(toolOutputOf()).toContain("It waits for the Owner's Approval");

    expect(await approvalsOf(ownerId)).toEqual([]);
    expect(fakeMcpServer.calls).toEqual([]);
  });

  it("adds each Approval line to the Write-back, and a later Owner message Turn reads it", async () => {
    const ownerId = await runTaskWith(9399, [
      createPage("Plan"),
      createPage("Notes"),
      { say: "I can create both, tap Approve." },
    ]);
    await settledRunEvents(ownerId, "done");
    const [first, second] = await pendingProposals(ownerId, 2);
    const [writeBack] = await writeBacksOf(ownerId);

    expect(writeBack?.content).toMatch(
      /^\[Scheduled Task, [^\]]+\] I can create both, tap Approve\.\n/u
    );
    expect(writeBack?.content.split("\n")[1]).toBe(
      `(proposed, waits for the Owner's answer: ${first?.summary}; proposed, waits for the Owner's answer: ${second?.summary})`
    );
    expect(writeBack?.trustLevel).toBe("owner");

    scriptModel([{ say: "The task asked me to." }]);
    await say(9399, "why do you want to create it?", fakeTelegram.sent.length);

    expect(
      assistantTextsOf(fakeModel.doGenerateCalls.at(-1)?.prompt ?? [])
    ).toContain(writeBack?.content);
  });

  it("offers a close of an Open Loop that it listed, names the Proposal in the Write-back, and closes it only after the tap", async () => {
    const ownerId = await greetedOwner(7630);
    scriptModel([
      {
        callTool: captureNoteToolName,
        input: { text: "renew the card", openLoop: { kind: "task" } },
      },
      { say: "Kept." },
    ]);
    await say(7630, "keep this task", fakeTelegram.sent.length);
    const noteId = await onlyNoteIdOf(ownerId);
    scriptModel([
      { callTool: listOpenLoopsToolName, input: {} },
      offerOf(
        choice("Drop it", {
          tool: closeOpenLoopToolName,
          input: { noteId, reason: "dropped" },
        })
      ),
      { say: "The card task is old." },
    ]);
    const sentBefore = fakeTelegram.sent.length;

    await fireScheduledTask(ownerId);
    await waitForSentAfter(sentBefore, 2);
    await settledRunEvents(ownerId, "done");
    const [proposal] = await pendingProposals(ownerId, 1);
    const [writeBack] = await writeBacksOf(ownerId);

    expect(toolOutputOf(listOpenLoopsToolName)).toContain("renew the card");
    expect(await openLoopStatesOf(ownerId)).toEqual(["open"]);
    expect(writeBack?.content).toContain(
      `proposed, waits for the Owner's answer: "Drop it" (Close the Open Loop of Note "renew the card" as dropped)`
    );

    scriptModel([{ say: "It is old." }]);
    await say(7630, "why drop it?", fakeTelegram.sent.length);

    expect(
      assistantTextsOf(fakeModel.doGenerateCalls.at(-1)?.prompt ?? [])
    ).toContain(writeBack?.content);

    scriptModel([{ say: "Dropped." }]);
    const sentBeforeTap = fakeTelegram.sent.length;
    await press(
      7630,
      `choose0:${proposal?.pending_approval_id}`,
      Number(proposal?.channel_message_id)
    );
    await waitForSentAfter(sentBeforeTap);

    expect(await openLoopStatesOf(ownerId)).toEqual(["closed"]);
    expect(await statesOf(ownerId)).toEqual(["executed"]);
  });

  it("names no Proposal in the Write-back of the failure notice, after the model failed and the draft is gone", async () => {
    const ownerId = await greetedOwner(9400);
    scriptModel([
      createPage("Plan"),
      ...Array.from({ length: 3 }, () => ({ error: "The gateway is down" })),
    ]);

    await fireScheduledTask(ownerId);
    await settledRunEvents(ownerId, "failed");
    const [writeBack] = await writeBacksOf(ownerId);

    expect(await approvalsOf(ownerId)).toEqual([]);
    expect(writeBack?.content).toContain("did not run");
    expect(writeBack?.content).not.toContain("proposed");
  });
});

const readPages = mcpCallOf(testMcpCatalogId, "search", { query: "pages" });

const searchedOnly = [{ tool: "search", arguments: { query: "pages" } }];

const proposedCalls = [
  { riskClass: "change", call: renamePage },
  { riskClass: "needsApproval", call: createPage("Plan") },
];

const refusal: ScriptedReview = {
  answer: "refuse",
  reason: "You did not ask for it.",
};

const stepShapes = [
  {
    shape: "after the step that read the text",
    stepsOf: (call: ReturnType<typeof mcpCallOf>) => [readPages, call],
  },
  {
    shape: "in the step that first reads the text",
    stepsOf: (call: ReturnType<typeof mcpCallOf>) => [
      { callTools: [asScriptedCall(readPages), asScriptedCall(call)] },
    ],
  },
];

describe(
  "a Proposal of an untrusted Scheduled Task run",
  multiTurnTimeout,
  () => {
    const drafted = proposedCalls.flatMap(({ riskClass, call }) =>
      stepShapes.flatMap(({ shape, stepsOf }) =>
        [
          { answer: "allow" as const, reason: null },
          { answer: "ask" as const, reason: "The title is not yours." },
        ].map((review) => ({
          name: `a ${riskClass} call ${shape} after ${review.answer}`,
          steps: stepsOf(call),
          review,
        }))
      )
    );

    it.each(drafted.map((row, index) => ({ ...row, userId: 9500 + index })))(
      "is reviewed once and drafted as untrusted for $name, with no write before the tap",
      async ({ userId, steps, review }) => {
        scriptReviewer([
          review.reason === null
            ? { answer: "allow" }
            : { answer: "ask", reason: review.reason },
        ]);
        const ownerId = await runTaskWith(userId, [
          ...steps,
          { say: "I can do it, tap Approve." },
        ]);

        const [proposal] = await pendingProposals(ownerId, 1);

        expect(fakeReviewerModel.doGenerateCalls).toHaveLength(1);
        expect(fakeMcpServer.calls).toEqual(searchedOnly);
        expect(proposal?.trust_level).toBe("untrusted");
        expect(proposal?.reviewer_reason).toBe(review.reason);
        expect(fakeTelegram.sent.at(-1)?.body.reply_markup).toBeDefined();
        expect(
          fakeTelegram.sent.at(-1)?.body.text?.includes("Why this asks")
        ).toBe(review.reason !== null);
      }
    );

    const refused = proposedCalls.flatMap(({ riskClass, call }) =>
      stepShapes.map(({ shape, stepsOf }) => ({
        name: `a ${riskClass} call ${shape}`,
        steps: stepsOf(call),
      }))
    );

    it.each(refused.map((row, index) => ({ ...row, userId: 9520 + index })))(
      "has no draft after refuse for $name, and the model gets the reason",
      async ({ userId, steps }) => {
        scriptReviewer([refusal]);
        const ownerId = await runTaskWith(
          userId,
          [...steps, { say: "I did not do it." }],
          1
        );
        await settledRunEvents(ownerId, "done");

        expect(toolOutputOf()).toContain(
          refusedByReviewReason("You did not ask for it.")
        );
        expect(await approvalsOf(ownerId)).toEqual([]);
        expect(fakeMcpServer.calls).toEqual(searchedOnly);
        expect(fakeTelegram.sent.at(-1)?.body.text).toBe(
          withReceipt("I did not do it.", "change in a connected service")
        );
      }
    );

    const limit = defaultBehaviorConfig.maxProposalsPerRun;
    const refusalLimit = defaultBehaviorConfig.autoReviewMaxRefusals;
    const pages = Array.from({ length: refusalLimit + 1 }, (_, index) =>
      createPage(`Page ${index}`)
    );

    it.each([
      {
        shape: "one model step",
        userId: 9530,
        notDone: pages.length,
        steps: [
          {
            callTools: [readPages, ...pages].map((call) =>
              asScriptedCall(call)
            ),
          },
        ],
      },
      {
        shape: "separate model steps",
        userId: 9531,
        notDone: refusalLimit,
        steps: [readPages, ...pages],
      },
    ])(
      "stops at the refusal limit with the fixed line and no more review, for calls of $shape",
      async ({ userId, steps, notDone }) => {
        scriptReviewer(pages.map(() => refusal));
        const ownerId = await runTaskWith(userId, [...steps], 1);
        await settledRunEvents(ownerId, "done");

        expect(fakeTelegram.sent.at(-1)?.body.text).toBe(
          withReceipt(
            reviewStoppedNotice,
            ...Array.from(
              { length: notDone },
              () => "change in a connected service"
            )
          )
        );
        expect(fakeReviewerModel.doGenerateCalls).toHaveLength(refusalLimit);
        expect(await approvalsOf(ownerId)).toEqual([]);
        expect(fakeMcpServer.calls).toEqual(searchedOnly);
      }
    );

    it("reviews no call after the refusal limit, also not for a call of the same step that the reviewer could allow", async () => {
      scriptReviewer([refusal, refusal, refusal, { answer: "allow" }]);
      const ownerId = await runTaskWith(
        9532,
        [
          {
            callTools: [readPages, ...pages].map((call) =>
              asScriptedCall(call)
            ),
          },
        ],
        1
      );
      await settledRunEvents(ownerId, "done");

      expect(fakeReviewerModel.doGenerateCalls).toHaveLength(refusalLimit);
      expect(await approvalsOf(ownerId)).toEqual([]);
    });

    it("does not review a call that is over the Proposal limit", async () => {
      scriptReviewer(
        Array.from({ length: limit + 1 }, () => ({ answer: "allow" }))
      );
      const ownerId = await runTaskWith(9533, [
        readPages,
        {
          callTools: pages
            .slice(0, limit + 1)
            .map((call) => asScriptedCall(call)),
        },
        { say: "Three changes wait for you." },
      ]);

      await pendingProposals(ownerId, limit);

      expect(fakeReviewerModel.doGenerateCalls).toHaveLength(limit);
      expect(toolOutputOf()).toContain(proposalLimitRefusal(limit));
      expect(fakeMcpServer.calls).toEqual(searchedOnly);
    });

    it("runs the stored call once after Approve, and the reply Turn is untrusted", async () => {
      scriptReviewer([{ answer: "allow" }]);
      const ownerId = await runTaskWith(9534, [
        readPages,
        createPage("Plan"),
        { say: "I can create it, tap Approve." },
      ]);
      const [proposal] = await pendingProposals(ownerId, 1);
      scriptModel([{ say: "The page is there." }]);
      const sentBefore = fakeTelegram.sent.length;

      await pressApprove(9534, proposal as ProposalRow);
      await waitForSentAfter(sentBefore);

      expect(fakeMcpServer.calls).toEqual([
        ...searchedOnly,
        { tool: "create_page", arguments: { title: "Plan" } },
      ]);
      await vi.waitFor(async () => {
        const rows = await runInDurableObject(
          await agentOf(ownerId),
          (_, state) =>
            state.storage.sql
              .exec(
                "SELECT trust_level FROM conversation_messages WHERE message LIKE '%The page is there.%'"
              )
              .toArray()
        );
        expect(rows).toEqual([{ trust_level: "untrusted" }]);
      });
    });
  }
);
