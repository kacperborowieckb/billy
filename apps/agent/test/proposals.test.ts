import { runInDurableObject } from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { textResult } from "../control/fake-mcp-options.ts";
import {
  encodeApprovalOrigin,
  ownerMessageBurstOrigin,
} from "../src/approval/approval-origin.ts";
import { proposalLimitRefusal } from "../src/approval/draft-approval.ts";
import { blockedCallReason } from "../src/approval/tool-gate.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import { staySilentToolName } from "../src/personal-agent/stay-silent-tool.ts";
import { Schedules } from "../src/schedule/schedules.ts";
import {
  fakeMcpServer,
  fakeModel,
  fakeTelegram,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import type { ModelPrompt } from "./fakes.ts";
import {
  agentOf,
  approvalsOf,
  mcpCallOf,
  ownerWithConnection,
  press,
  pressApprove,
  say,
  statesOf,
  toolOutputOf,
  waitForSentAfter,
} from "./mcp-approval-flow.ts";
import type { ApprovalRow } from "./mcp-approval-flow.ts";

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

interface ProposalRow extends ApprovalRow {
  readonly origin: string;
  readonly trust_level: string;
}

const proposalsOf = async (ownerId: string) =>
  (await approvalsOf(ownerId)) as ProposalRow[];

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

const pendingProposals = (ownerId: string, count: number) =>
  vi.waitFor(async () => {
    const rows = await proposalsOf(ownerId);
    expect(rows.map((row) => row.state)).toEqual(
      Array.from({ length: count }, () => "pending")
    );
    return rows;
  });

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

const buttonsOf = (row: ProposalRow) => [
  { text: "Approve", callback_data: `approve:${row.pending_approval_id}` },
  { text: "Reject", callback_data: `reject:${row.pending_approval_id}` },
  { text: "Details", callback_data: `details:${row.pending_approval_id}` },
];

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

  it("is denied with no draft after the run read text from outside", async () => {
    const ownerId = await runTaskWith(
      9398,
      [
        mcpCallOf(testMcpCatalogId, "search", { query: "pages" }),
        createPage("Plan"),
        { say: "I would create the page." },
      ],
      1
    );

    await settledRunEvents(ownerId, "done");

    expect(toolOutputOf()).toContain(blockedCallReason);
    expect(await approvalsOf(ownerId)).toEqual([]);
    expect(fakeMcpServer.calls).toEqual([
      { tool: "search", arguments: { query: "pages" } },
    ]);
    expect(fakeTelegram.sent.at(-1)?.body.text).toBe(
      "I would create the page."
    );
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
