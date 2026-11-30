import {
  abortAllDurableObjects,
  runDurableObjectAlarm,
  runInDurableObject,
} from "cloudflare:test";
import { Effect, Option } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { textResult } from "../control/fake-mcp-options.ts";
import { draftChoiceProposal } from "../src/approval/draft-proposal.ts";
import { PendingApprovals } from "../src/approval/pending-approvals.ts";
import { makeProposalToolName } from "../src/approval/proposal.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import { callMcpToolToolName } from "../src/mcp/mcp-tool-names.ts";
import { alwaysAskReview } from "../src/model-gateway/tool-approval.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { agentToolServices } from "../src/personal-agent/agent-tool-services.ts";
import { unrunActionsOpening } from "../src/personal-agent/approval-result-turn.ts";
import { mainConversationTools } from "../src/personal-agent/owner-message-tools.ts";
import { advanceUntil, useFakeClock } from "./fake-clock.ts";
import {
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
  press,
  say,
} from "./mcp-approval-flow.ts";
import { fakeTurnServicesOf } from "./worker.ts";

useFakeClock();

beforeEach(() => {
  resetFakes();
  fakeMcpServer.speakModernEra(true);
});

const proposalMessageId = 500;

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
  scriptModel([{ say: "Ready." }]);
  await say(userId, "tidy my pages", 0);
  const [turn] = await rowsOf<{ event_id: string }>(
    ownerId,
    "SELECT event_id FROM inbox_events ORDER BY sequence DESC LIMIT 1"
  );
  const turnEventId = turn?.event_id ?? "";
  const actions = [
    serviceAction("create_page", { title: "First page" }),
    serviceAction(secondTool, secondArguments[secondTool] ?? {}),
    serviceAction("create_page", { title: "Third page" }),
  ];
  const pendingApprovalId = await runInDurableObject(
    await agentOf(ownerId),
    (instance) =>
      instance.runtime.runPromise(
        Effect.gen(function* offerEffect() {
          const tools = mainConversationTools(
            Option.none(),
            {
              ...(yield* agentToolServices),
              behavior: defaultBehaviorConfig,
            },
            turnEventId
          );
          const outcome = yield* draftChoiceProposal(
            {
              turnEventId,
              trustLevel: "owner",
              sourceConnections: [],
              tools: {},
              callReview: alwaysAskReview,
              expiryMillis: defaultBehaviorConfig.pendingApprovalExpiryMillis,
            },
            { [callMcpToolToolName]: tools[callMcpToolToolName] },
            {
              callId: "seeded-offer",
              name: makeProposalToolName,
              input: { choices: [{ name: "Do all 3", actions }] },
            }
          );
          if (outcome._tag === "Refused") {
            return yield* Effect.die(outcome.reason);
          }
          const { pendingApprovalId: id } = outcome.draft;
          const approvals = yield* PendingApprovals;
          yield* approvals.openDrafts({
            turnEventId,
            approvalMessages: [
              {
                pendingApprovalId: id,
                channelMessageId: String(proposalMessageId),
              },
            ],
          });
          return id;
        }).pipe(Effect.provide(fakeTurnServicesOf(OwnerIdSchema.make(ownerId))))
      )
  );
  scriptModel([{ say: "I stopped after the second page." }]);
  const tapAll = () =>
    press(userId, `choose0:${pendingApprovalId}`, proposalMessageId);
  return { ownerId, pendingApprovalId, tapAll };
};

const calledTools = () => fakeMcpServer.calls.map(({ tool }) => tool);

const expectStoppedAtSecond = async (
  ownerId: string,
  pendingApprovalId: string,
  { state, label }: { readonly state: string; readonly label: string }
) => {
  await advanceUntil(() =>
    expect(fakeTelegram.sent.map(({ body }) => body.text)).toContain(
      "I stopped after the second page."
    )
  );
  expect(await runStatesOf(ownerId)).toEqual(["executed", state]);
  expect(
    await rowsOf(
      ownerId,
      "SELECT state FROM pending_approvals WHERE kind = 'choice_proposal'"
    )
  ).toEqual([{ state }]);
  const lines = (fakeTelegram.edits.at(-1)?.body.text ?? "").split("\n");
  expect(lines[1]).toMatch(/^- Done: .*First page/u);
  expect(lines[2]).toMatch(new RegExp(`^- ${label}: `, "u"));
  expect(lines[3]).toMatch(/^- Did not run: .*Third page/u);
  const reply = JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt);
  expect(reply).toContain(`${pendingApprovalId}.1`);
  expect(reply).not.toContain(`${pendingApprovalId}.2`);
  expect(reply).toContain(unrunActionsOpening);
  expect(reply.slice(reply.indexOf(unrunActionsOpening))).toContain(
    "Third page"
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
      },
      {
        name: "is not confirmed",
        userId: 8841,
        tool: "slow_write",
        state: "unconfirmed",
        label: "Not confirmed",
      },
      {
        name: "gets a Server Question",
        userId: 8842,
        tool: "rename_page",
        state: "asked",
        label: "The service asks",
      },
    ])(
      "stops at an action that $name",
      async ({ userId, tool, state, label }) => {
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

        await tapAll();
        await expectStoppedAtSecond(ownerId, pendingApprovalId, {
          state,
          label,
        });
        await tapAll();

        expect(calledTools()).toEqual(["create_page", tool]);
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
      });
      await tapAll();
      await runDurableObjectAlarm(await agentOf(ownerId));
      expect(calledTools()).toEqual(["create_page", "slow_write"]);
    });
  }
);
