import { runInDurableObject } from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { proposalLimitRefusal } from "../src/approval/draft-approval.ts";
import { refusedByReviewReason } from "../src/auto-review/turn-review.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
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
  it("runs nothing after Reject, also when the Owner then taps Approve", async () => {
    const ownerId = await runTaskWith(9393, [
      createPage("Plan"),
      { say: "I can create it, tap Approve." },
    ]);
    const [proposal] = await pendingProposals(ownerId, 1);
    const sentBefore = fakeTelegram.sent.length;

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
    expect(fakeTelegram.sent).toHaveLength(sentBefore);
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

const proposedCalls = [{ callClass: "Undoable", call: renamePage }];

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
    const drafted = [
      {
        name: "a change call after the step that read the text after allow",
        userId: 9500,
        steps: [readPages, renamePage],
        review: { reason: null },
      },
      {
        name: "a change call in the step that first reads the text after allow",
        userId: 9502,
        steps: [
          {
            callTools: [asScriptedCall(readPages), asScriptedCall(renamePage)],
          },
        ],
        review: { reason: null },
      },
      {
        name: "a destructive call in the step that first reads the text after ask",
        userId: 9507,
        steps: [
          {
            callTools: [
              asScriptedCall(readPages),
              asScriptedCall(createPage("Plan")),
            ],
          },
        ],
        review: { reason: "The title is not yours." },
      },
    ];

    it.each(drafted)(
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

    const refused = proposedCalls.flatMap(({ callClass, call }) =>
      stepShapes.map(({ shape, stepsOf }) => ({
        name: `a ${callClass} call ${shape}`,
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
          "I did not do it.\n\nNot done: change in Test server"
        );
      }
    );

    const limit = defaultBehaviorConfig.maxProposalsPerRun;
    const refusalLimit = defaultBehaviorConfig.autoReviewMaxRefusals;
    const pages = Array.from({ length: refusalLimit + 1 }, (_, index) =>
      createPage(`Page ${index}`)
    );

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
