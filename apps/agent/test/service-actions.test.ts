import { runInDurableObject } from "cloudflare:test";
import { Schema } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { textResult } from "../control/fake-mcp-options.ts";
import { fakeNotionTools } from "../control/mcp-flow/fake-notion-tools.ts";
import { notionCatalogEntry } from "../control/mcp-flow/notion-profile-entry.ts";
import { unchangingActionRefusal } from "../src/approval/draft-proposal.ts";
import { removedChoiceNoticeOf } from "../src/approval/proposal-review.ts";
import { makeProposalToolName } from "../src/approval/proposal-tool-names.ts";
import { ProposalOfferSchema } from "../src/approval/proposal.ts";
import { blockedCallReason } from "../src/approval/tool-gate.ts";
import { ReviewRequestSchema } from "../src/auto-review/review-request.ts";
import { refusedByReviewReason } from "../src/auto-review/turn-review.ts";
import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import { callMcpToolToolName } from "../src/mcp/mcp-tool-names.ts";
import { reconnectInstruction } from "../src/mcp/mcp-tool-services.ts";
import { markUntrustedContent } from "../src/notes/note.ts";
import { setTimeZoneToolName } from "../src/preferences/set-time-zone-tool.ts";
import {
  fakeMcpServer,
  fakeModel,
  fakeReviewerModel,
  fakeTelegram,
  resetFakes,
  scriptModel,
  scriptReviewer,
} from "./fakes.ts";
import {
  agentOf,
  ownerWithConnection,
  pendingProposals,
  press,
  proposalsOf,
  say,
  waitForSentAfter,
} from "./mcp-approval-flow.ts";
import type { ProposalRow } from "./mcp-approval-flow.ts";

type Arguments = Readonly<Record<string, unknown>>;

const serviceAction = (
  tool: string,
  args: Arguments,
  connection: string = testMcpCatalogId
) => ({
  tool: callMcpToolToolName,
  input: { connection, tool, arguments: args },
});

const offerOf = (
  ...choices: readonly {
    readonly name: string;
    readonly actions: readonly unknown[];
  }[]
) => ({ callTool: makeProposalToolName, input: { choices } });

const offered = async (
  userId: number,
  ownerId: string,
  ...steps: Parameters<typeof scriptModel>[0]
) => {
  scriptModel([...steps, { say: "Here is my offer." }]);
  await say(userId, "what should I change?", fakeTelegram.sent.length);
  const [proposal] = await pendingProposals(ownerId, 1);
  return proposal as ProposalRow & { readonly proposal: string };
};

const storedOfferOf = ({ proposal }: { readonly proposal: string }) =>
  Schema.decodeUnknownSync(Schema.fromJsonString(ProposalOfferSchema))(
    proposal
  );

const buttonTextsOf = ({ pending_approval_id }: ProposalRow) =>
  fakeTelegram.sent
    .flatMap(({ body }) => body.reply_markup?.inline_keyboard ?? [])
    .flat()
    .flatMap((button) =>
      "callback_data" in button &&
      button.callback_data?.endsWith(pending_approval_id)
        ? [button.text]
        : []
    );

const tapFirstChoice = (userId: number, proposal: ProposalRow) =>
  press(
    userId,
    `choose0:${proposal.pending_approval_id}`,
    Number(proposal.channel_message_id)
  );

const proposalOutputs = () =>
  (fakeModel.doGenerateCalls.at(-1)?.prompt ?? [])
    .flatMap((message) => (message.role === "tool" ? message.content : []))
    .flatMap((part) =>
      part.type === "tool-result" && part.toolName === makeProposalToolName
        ? [JSON.stringify(part.output)]
        : []
    );

const reviewedCalls = () =>
  fakeReviewerModel.doGenerateCalls.map(({ prompt }) => {
    const content = prompt.find((message) => message.role === "user")?.content;
    const text = Array.isArray(content)
      ? content.map((part) => (part.type === "text" ? part.text : "")).join("")
      : "";
    return Schema.decodeUnknownSync(Schema.fromJsonString(ReviewRequestSchema))(
      text
    ).plannedCall;
  });

const quotedInOutput = (text: string) => JSON.stringify(text).slice(1, -1);

const stateOfProposal = async (ownerId: string) => {
  const rows = await proposalsOf(ownerId);
  return rows.map(({ state }) => state);
};

beforeEach(() => {
  resetFakes();
  fakeMcpServer.answerWith(() => textResult("Done"));
});

describe("a service call as an action", { timeout: 30_000 }, () => {
  it.each([
    {
      riskClass: "change",
      userId: 9900,
      tool: "rename_page",
      args: { id: "1", title: "Plan" },
    },
    {
      riskClass: "needsApproval",
      userId: 100_493,
      tool: "create_page",
      args: { title: "Plan" },
    },
  ])(
    "offers a call of the class $riskClass with Reject and Details and runs the stored call once after the tap",
    async ({ userId, tool, args }) => {
      const ownerId = await ownerWithConnection(userId);

      const proposal = await offered(
        userId,
        ownerId,
        offerOf({ name: "Do it", actions: [serviceAction(tool, args)] })
      );
      const beforeTap = [...fakeMcpServer.calls];
      scriptModel([{ say: "It is done." }]);
      const sentBefore = fakeTelegram.sent.length;
      await tapFirstChoice(userId, proposal);
      await waitForSentAfter(sentBefore);
      await tapFirstChoice(userId, proposal);

      expect(beforeTap).toEqual([]);
      expect(buttonTextsOf(proposal)).toEqual(["Do it", "Reject", "Details"]);
      expect(storedOfferOf(proposal).choices[0]?.actions).toMatchObject([
        { expectedFingerprint: expect.any(String), quick: false },
      ]);
      await vi.waitFor(async () =>
        expect(await stateOfProposal(ownerId)).toEqual(["executed"])
      );
      expect(fakeMcpServer.calls).toEqual([{ tool, arguments: args }]);
    }
  );

  it("stores the one ready Connection of an action that names none", async () => {
    const userId = 100_494;
    const ownerId = await ownerWithConnection(userId);

    const proposal = await offered(
      userId,
      ownerId,
      offerOf({
        name: "Create it",
        actions: [
          {
            tool: callMcpToolToolName,
            input: { tool: "create_page", arguments: { title: "Plan" } },
          },
        ],
      })
    );

    expect(storedOfferOf(proposal).choices[0]?.actions).toMatchObject([
      { frozenInput: { connection: testMcpCatalogId } },
    ]);
  });

  it("refuses a call that reads, is blocked, or cannot run, and stores nothing", async () => {
    const userId = 100_495;
    const ownerId = await ownerWithConnection(userId);
    const refused = [
      {
        action: serviceAction("search", { query: "plan" }),
        reason: unchangingActionRefusal,
      },
      {
        action: serviceAction("wipe_workspace", {}),
        reason: blockedCallReason,
      },
      {
        action: serviceAction("no_such_tool", {}),
        reason: 'has no tool named "no_such_tool"',
      },
    ];
    scriptModel([
      {
        callTools: refused.map(({ action }) => ({
          tool: makeProposalToolName,
          input: offerOf({ name: "Do it", actions: [action] }).input,
        })),
      },
      { say: "No offer." },
    ]);

    await say(userId, "what should I change?", 0);

    const outputs = proposalOutputs();
    expect(outputs).toHaveLength(refused.length);
    for (const [index, { reason }] of refused.entries()) {
      expect(outputs[index]).toContain(quotedInOutput(reason));
    }
    expect(await proposalsOf(ownerId)).toEqual([]);
    expect(fakeMcpServer.calls).toEqual([]);
  });

  it("sends a Reconnect button when a reply Turn offers a call of a service that needs a new sign-in", async () => {
    const userId = 100_496;
    const ownerId = await ownerWithConnection(userId);
    const proposal = await offered(
      userId,
      ownerId,
      offerOf({
        name: "Set it",
        actions: [
          {
            tool: setTimeZoneToolName,
            input: { timeZone: "Europe/Warsaw" },
          },
        ],
      })
    );
    await runInDurableObject(await agentOf(ownerId), (_, state) =>
      state.storage.sql.exec(
        "UPDATE mcp_connections SET state = 'needs_sign_in'"
      )
    );
    scriptModel([
      offerOf({
        name: "Create it",
        actions: [serviceAction("create_page", { title: "Plan" })],
      }),
      { say: "Sign in again." },
    ]);
    const sentBefore = fakeTelegram.sent.length;

    await tapFirstChoice(userId, proposal);

    await waitForSentAfter(sentBefore, 2);
    expect(fakeTelegram.sent.at(-1)?.body.text).toBe("Reconnect Test server");
    expect(proposalOutputs().at(-1)).toContain(
      quotedInOutput(reconnectInstruction)
    );
    expect(await stateOfProposal(ownerId)).toEqual(["executed"]);
  });

  it("sends the confirmation argument of the tool after the tap", async () => {
    const userId = 100_497;
    fakeMcpServer.useTools(fakeNotionTools);
    const tool = "notion-delete-databases";
    const args = { database_ids: ["database-1"], user_confirmed: false };
    const ownerId = await ownerWithConnection(
      userId,
      notionCatalogEntry.catalogId
    );
    const writes = () =>
      fakeMcpServer.calls.filter((call) => call.tool === tool);
    const proposal = await offered(
      userId,
      ownerId,
      offerOf({
        name: "Delete it",
        actions: [serviceAction(tool, args, notionCatalogEntry.catalogId)],
      })
    );
    const beforeTap = writes();
    scriptModel([{ say: "It is done." }]);
    const sentBefore = fakeTelegram.sent.length;

    await tapFirstChoice(userId, proposal);
    await waitForSentAfter(sentBefore);

    expect(beforeTap).toEqual([]);
    expect(writes()).toEqual([
      { tool, arguments: { ...args, user_confirmed: true } },
    ]);
  });

  it("removes the Choice with an action that the reviewer refuses in an untrusted Turn", async () => {
    const userId = 100_498;
    const ownerId = await ownerWithConnection(userId);
    scriptReviewer([
      { answer: "allow" },
      { answer: "refuse", reason: "Not asked for." },
      { answer: "allow" },
    ]);
    const [first, second, third] = ["First", "Second", "Third"].map((title) =>
      serviceAction("create_page", { title })
    );
    const readFirst = serviceAction("search", { query: "plan" });

    const proposal = await offered(
      userId,
      ownerId,
      { callTool: readFirst.tool, input: readFirst.input },
      offerOf(
        { name: "Create two", actions: [first, second] },
        { name: "Create one", actions: [third] }
      )
    );

    expect(storedOfferOf(proposal).choices.map(({ name }) => name)).toEqual([
      "Create one",
    ]);
    expect(proposalOutputs().at(-1)).toContain(
      quotedInOutput(
        removedChoiceNoticeOf(
          "Create two",
          refusedByReviewReason("Not asked for.")
        )
      )
    );
    expect(reviewedCalls()).toEqual(
      [
        { action: first, name: "Create two" },
        { action: second, name: "Create two" },
        { action: third, name: "Create one" },
      ].map(({ action, name }) => ({
        tool: callMcpToolToolName,
        input: action?.input,
        buttonName: markUntrustedContent(name),
      }))
    );
    expect(fakeMcpServer.calls.map(({ tool }) => tool)).toEqual(["search"]);
  });
});
