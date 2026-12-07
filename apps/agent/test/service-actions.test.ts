import { runInDurableObject } from "cloudflare:test";
import { Schema } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { textResult } from "../control/fake-mcp-options.ts";
import { makeProposalToolName } from "../src/approval/proposal-tool-names.ts";
import { ProposalOfferSchema } from "../src/approval/proposal.ts";
import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import { callMcpToolToolName } from "../src/mcp/mcp-tool-names.ts";
import { reconnectInstruction } from "../src/mcp/mcp-tool-services.ts";
import { setTimeZoneToolName } from "../src/preferences/set-time-zone-tool.ts";
import {
  fakeMcpServer,
  fakeModel,
  fakeTelegram,
  resetFakes,
  scriptModel,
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
});
