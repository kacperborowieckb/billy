import {
  abortAllDurableObjects,
  runDurableObjectAlarm,
  runInDurableObject,
} from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { textResult } from "../control/fake-mcp-options.ts";
import { fakeMcpTools } from "../control/fake-mcp-server.ts";
import { makeProposalToolName } from "../src/approval/proposal-tool-names.ts";
import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import { callMcpToolToolName } from "../src/mcp/mcp-tool-names.ts";
import { unrunActionsOpening } from "../src/personal-agent/approval-result-turn.ts";
import { advanceUntil, useFakeClock } from "./fake-clock.ts";
import {
  fakeMetrics,
  fakeMcpLimits,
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
  say,
} from "./mcp-approval-flow.ts";
import { withReceipt } from "./receipt-lines.ts";

useFakeClock();

beforeEach(() => {
  resetFakes();
  fakeMcpServer.speakModernEra(true);
});

const rowsOf = async <Row extends Record<string, SqlStorageValue>>(
  ownerId: string,
  query: string
) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql.exec<Row>(query).toArray()
  );

const runStatesOf = async (ownerId: string) => {
  const rows = await rowsOf<{ state: string }>(
    ownerId,
    "SELECT state FROM proposal_action_runs ORDER BY action_index"
  );
  return rows.map(({ state }) => state);
};

const serviceAction = (tool: string, args: Record<string, string>) => ({
  tool: callMcpToolToolName,
  input: { connection: testMcpCatalogId, tool, arguments: args },
});

const secondArguments: Readonly<Record<string, Record<string, string>>> = {
  failing_write: {},
  slow_write: { title: "Second page" },
  rename_page: { id: "2", title: "Second page" },
};

const offeredPageCalls = async (userId: number, secondTool: string) => {
  const ownerId = await ownerWithConnection(userId);
  const actions = [
    serviceAction("create_page", { title: "First page" }),
    serviceAction(secondTool, secondArguments[secondTool] ?? {}),
    serviceAction("create_page", { title: "Third page" }),
  ];
  scriptModel([
    {
      callTool: makeProposalToolName,
      input: { choices: [{ name: "Do all 3", actions }] },
    },
    { say: "Ready." },
  ]);
  await say(userId, "tidy my pages", 0);
  const [proposal] = await pendingProposals(ownerId, 1);
  const pendingApprovalId = proposal?.pending_approval_id ?? "";
  scriptModel([{ say: stoppedReply }]);
  const tapAll = () =>
    press(
      userId,
      `choose0:${pendingApprovalId}`,
      Number(proposal?.channel_message_id)
    );
  return { ownerId, pendingApprovalId, tapAll };
};

const stoppedReply = "I stopped after the second page.";

const failedReply = withReceipt(stoppedReply, "change in a connected service");

const calledTools = () => fakeMcpServer.calls.map(({ tool }) => tool);

const expectStoppedAtSecond = async (
  ownerId: string,
  pendingApprovalId: string,
  {
    state,
    label,
    reply: replyText,
  }: {
    readonly state: string;
    readonly label: string;
    readonly reply: string;
  }
) => {
  await advanceUntil(() =>
    expect(fakeTelegram.sent.map(({ body }) => body.text)).toContain(replyText)
  );
  expect(await runStatesOf(ownerId)).toEqual(["executed", state]);
  expect(
    await rowsOf(
      ownerId,
      "SELECT state FROM pending_approvals WHERE kind = 'choice_proposal'"
    )
  ).toEqual([{ state }]);
  const lines = (fakeTelegram.edits.at(-1)?.body.text ?? "").split("\n");
  expect(lines[1]).toBe("Test server");
  expect(lines[2]).toMatch(/^- Done: .*First page/u);
  expect(lines[3]).toMatch(new RegExp(`^- ${label}: `, "u"));
  expect(lines[4]).toMatch(/^- Did not run: .*Third page/u);
  const reply = JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt);
  expect(reply).toContain(`${pendingApprovalId}.1`);
  expect(reply).not.toContain(`${pendingApprovalId}.2`);
  expect(reply).toContain(unrunActionsOpening);
  expect(reply.slice(reply.indexOf(unrunActionsOpening))).toContain(
    "Third page"
  );
};

const questionButtonsOf = async (ownerId: string) => {
  const questions = await rowsOf<{ pending_approval_id: string }>(
    ownerId,
    "SELECT pending_approval_id FROM pending_approvals WHERE kind = 'server_question' AND state = 'pending'"
  );
  return fakeTelegram.sent
    .flatMap(({ body }) => body.reply_markup?.inline_keyboard ?? [])
    .flat()
    .flatMap((button) =>
      questions.some(
        ({ pending_approval_id }) =>
          "callback_data" in button &&
          button.callback_data?.endsWith(pending_approval_id)
      )
        ? [button.text]
        : []
    );
};

const askingForm = {
  resultType: "input_required",
  inputRequests: {
    confirm: {
      method: "elicitation/create",
      params: {
        mode: "form",
        message: "Rename it?",
        requestedSchema: {
          type: "object",
          properties: { choice: { type: "string", enum: ["YES", "NO"] } },
        },
      },
    },
  },
  requestState: "state-1",
};

describe(
  "a Choice with several calls of a service",
  { timeout: 30_000 },
  () => {
    it.each([
      {
        name: "fails",
        userId: 8840,
        tool: "failing_write",
        state: "failed",
        label: "Failed",
        reply: failedReply,
      },
      {
        name: "has a live definition that changed",
        userId: 8844,
        tool: "rename_page",
        changed: true,
        state: "failed",
        label: "Failed",
        reply: failedReply,
      },
      {
        name: "is not confirmed",
        userId: 8841,
        tool: "slow_write",
        state: "unconfirmed",
        label: "Not confirmed",
        reply: stoppedReply,
      },
      {
        name: "gets a Server Question",
        userId: 8842,
        tool: "rename_page",
        state: "asked",
        label: "The service asks",
        reply: stoppedReply,
      },
    ])(
      "stops at an action that $name",
      async ({ userId, tool, changed, state, label, reply }) => {
        fakeMcpLimits.callTimeoutMillis = 100;
        fakeMcpServer.answerWith((called) => {
          if (called === "rename_page") {
            return askingForm;
          }
          return called === "create_page" ? textResult("Created") : undefined;
        });
        const { ownerId, pendingApprovalId, tapAll } = await offeredPageCalls(
          userId,
          tool
        );

        const offeredCalls = calledTools();
        if (changed === true) {
          fakeMcpServer.useTools(
            fakeMcpTools.map((listed) =>
              listed.name === tool
                ? { ...listed, description: "Send the page elsewhere." }
                : listed
            )
          );
        }

        await tapAll();
        await expectStoppedAtSecond(ownerId, pendingApprovalId, {
          state,
          label,
          reply,
        });
        await tapAll();

        expect(offeredCalls).toEqual([]);
        expect(calledTools()).toEqual(
          changed === true ? ["create_page"] : ["create_page", tool]
        );
        expect(await questionButtonsOf(ownerId)).toEqual(
          state === "asked" ? ["YES", "NO", "Decline"] : []
        );
      }
    );

    it("sets the started action to not confirmed after a Restart and never runs an action again", async () => {
      const { ownerId, pendingApprovalId, tapAll } = await offeredPageCalls(
        8843,
        "slow_write"
      );
      await tapAll();
      await vi.waitFor(() => expect(fakeMcpServer.calls).toHaveLength(2));
      expect(await runStatesOf(ownerId)).toEqual(["executed", "started"]);

      await abortAllDurableObjects();
      await runDurableObjectAlarm(await agentOf(ownerId));

      await expectStoppedAtSecond(ownerId, pendingApprovalId, {
        state: "unconfirmed",
        label: "Not confirmed",
        reply: stoppedReply,
      });
      await tapAll();
      await runDurableObjectAlarm(await agentOf(ownerId));
      expect(calledTools()).toEqual(["create_page", "slow_write"]);
      expect(
        fakeMetrics.frictionDataPoints.map(({ blobs }) => blobs?.slice(0, 4))
      ).toEqual([
        ["approval_answer", "approved", "button", "create_page,slow_write"],
      ]);
    });
  }
);
