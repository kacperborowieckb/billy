import { runInDurableObject } from "cloudflare:test";
import { sql } from "drizzle-orm";
import { Effect, Layer } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { textResult } from "../control/fake-mcp-options.ts";
import {
  encodeApprovalOrigin,
  ownerMessageBurstOrigin,
} from "../src/approval/approval-origin.ts";
import type { ApprovalOrigin } from "../src/approval/approval-origin.ts";
import { newPendingApprovalId } from "../src/approval/pending-approval-id.ts";
import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import { callMcpToolToolName } from "../src/mcp/mcp-tool-names.ts";
import type { TrustLevel } from "../src/notes/note.ts";
import { AgentStorage } from "../src/personal-agent/agent-storage.ts";
import personalAgentMigrations from "../src/personal-agent/migrations/migrations.js";
import { TurnTraces } from "../src/tracing/turn-trace.ts";
import {
  fakeMcpServer,
  fakeModel,
  fakeTelegram,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import {
  agentOf,
  approvalsOf,
  askForCall,
  mcpCallOf,
  ownerWithConnection,
  press,
  pressApprove,
  say,
  statesOf,
  waitForSentAfter,
} from "./mcp-approval-flow.ts";
import type { ApprovalRow } from "./mcp-approval-flow.ts";
import { fakeToolFingerprintOf } from "./mcp-fake-fingerprint.ts";
import { addOwner } from "./telegram-requests.ts";

const originMigration = "20261130120932_approval_origin";

const sideSessionOrigin: ApprovalOrigin = {
  _tag: "SideSessionRun",
  runEventId: "side-session-run",
  proactiveMessageEventId: "side-session-run",
};

const createCall = mcpCallOf(testMcpCatalogId, "create_page", {
  title: "New",
});

const channelMessageId = "4242";

interface OriginRow extends ApprovalRow {
  readonly kind: string;
  readonly origin: string;
}

const originRowsOf = async (ownerId: string) => {
  const rows = await approvalsOf(ownerId);
  return rows as OriginRow[];
};

const draftedBySideSession = async (userId: number, trustLevel: TrustLevel) => {
  const ownerId = await ownerWithConnection(userId);
  scriptModel([{ say: "Hello." }]);
  await say(userId, "hello from the main chat", 0);
  const pendingApprovalId = newPendingApprovalId();
  const fingerprint = await fakeToolFingerprintOf("create_page");
  await runInDurableObject(await agentOf(ownerId), (_, state) => {
    state.storage.sql.exec(
      "INSERT INTO pending_approvals (pending_approval_id, position, turn_event_id, tool_call_id, tool_name, frozen_input, summary, state, trust_level, created_at, expires_at, channel_message_id, expected_fingerprint, origin) VALUES (?, 1, 'side-session-run', 'side-session-call', ?, ?, 'Test server: create page \"New\"', 'pending', ?, '2026-01-01T00:00:00.000Z', '2100-01-01T00:00:00.000Z', ?, ?, ?)",
      pendingApprovalId,
      callMcpToolToolName,
      JSON.stringify(createCall.input),
      trustLevel,
      channelMessageId,
      fingerprint,
      encodeApprovalOrigin(sideSessionOrigin)
    );
  });
  const [approval] = await originRowsOf(ownerId);
  return { ownerId, approval: approval as OriginRow };
};

const approveAndWaitForReply = async (
  userId: number,
  approval: ApprovalRow,
  messages = 1
) => {
  const sentBefore = fakeTelegram.sent.length;
  await pressApprove(userId, approval);
  await waitForSentAfter(sentBefore, messages);
};

const handledPressEventIds = (ownerId: string, presses: number) =>
  vi.waitFor(async () => {
    const rows = await runInDurableObject(await agentOf(ownerId), (_, state) =>
      state.storage.sql
        .exec<{ event_id: string }>(
          "SELECT event_id FROM inbox_events WHERE kind = 'ApprovalAnswered' AND state = 'done' ORDER BY sequence"
        )
        .toArray()
    );
    expect(rows).toHaveLength(presses);
    return rows.map((row) => row.event_id);
  });

const replyTrustChangesOf = async (ownerId: string, eventId: string) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      TurnTraces.pipe(
        Effect.flatMap((traces) => traces.readReplies),
        Effect.map((stored) =>
          stored
            .filter(({ trace }) => trace.eventId === eventId)
            .map(({ trace }) => trace.trustLevelChange?.toolName ?? null)
        )
      )
    )
  );

beforeEach(() => {
  resetFakes();
});

const multiTurnTimeout = { timeout: 30_000 };

describe("the origin of a Pending Approval", multiTurnTimeout, () => {
  it("is the Owner message Burst for a draft of an Owner message Turn", async () => {
    const { ownerId } = await askForCall(9380, createCall);

    const [approval] = await originRowsOf(ownerId);

    expect(approval?.origin).toBe(
      encodeApprovalOrigin(ownerMessageBurstOrigin)
    );
  });

  it.each([
    { trustLevel: "owner", userId: 9381, changes: callMcpToolToolName },
    { trustLevel: "untrusted", userId: 9382, changes: null },
  ] as const)(
    "of a Side Session run, with stored trust level $trustLevel, runs the stored call once and answers in the main conversation",
    async ({ trustLevel, userId, changes }) => {
      fakeMcpServer.answerWith(() => textResult("Page created"));
      const { ownerId, approval } = await draftedBySideSession(
        userId,
        trustLevel
      );
      scriptModel([{ say: "The page is there." }]);

      await approveAndWaitForReply(userId, approval);
      await pressApprove(userId, approval);
      const [answerEventId] = await handledPressEventIds(ownerId, 2);

      expect(fakeMcpServer.calls).toEqual([
        { tool: "create_page", arguments: { title: "New" } },
      ]);
      expect(await statesOf(ownerId)).toEqual(["executed"]);
      expect(fakeTelegram.sent.at(-1)?.body.text).toBe("The page is there.");
      const prompt = JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt);
      expect(prompt).toContain("hello from the main chat");
      expect(prompt).toContain("Page created");
      expect(
        await replyTrustChangesOf(ownerId, answerEventId as string)
      ).toEqual([changes]);
    }
  );

  it("passes to a Server Question of the approved call, which runs after the answer", async () => {
    fakeMcpServer.speakModernEra(true);
    fakeMcpServer.answerWith((_tool, _args, params) =>
      params.inputResponses === undefined
        ? {
            resultType: "input_required",
            inputRequests: {
              confirm: {
                method: "elicitation/create",
                params: {
                  mode: "form",
                  message: "Create the page?",
                  requestedSchema: {
                    type: "object",
                    properties: {
                      choice: { type: "string", enum: ["YES", "NO"] },
                    },
                  },
                },
              },
            },
            requestState: "state-1",
          }
        : textResult("Page created")
    );
    const { ownerId, approval } = await draftedBySideSession(9383, "untrusted");
    scriptModel([{ say: "Test server asks you to confirm." }]);
    await approveAndWaitForReply(9383, approval, 2);
    const question = await vi.waitFor(async () => {
      const rows = await originRowsOf(ownerId);
      expect(rows.map((row) => row.state)).toEqual(["asked", "pending"]);
      return rows[1] as OriginRow;
    });
    expect(question.origin).toBe(encodeApprovalOrigin(sideSessionOrigin));
    scriptModel([{ say: "Done." }]);
    const sentBefore = fakeTelegram.sent.length;

    await press(
      9383,
      `choose0:${question.pending_approval_id}`,
      Number(question.channel_message_id)
    );
    await waitForSentAfter(sentBefore);

    const createdPage = { tool: "create_page", arguments: { title: "New" } };
    expect(fakeMcpServer.calls).toEqual([createdPage, createdPage]);
    expect(fakeMcpServer.callParams.at(-1)).toMatchObject({
      requestState: "state-1",
      inputResponses: {
        confirm: { action: "accept", content: { choice: "YES" } },
      },
    });
    expect(await statesOf(ownerId)).toEqual(["asked", "executed"]);
  });
});

const migrationsBeforeOrigin = Object.fromEntries(
  Object.entries(personalAgentMigrations.migrations).filter(
    ([name]) => name < originMigration
  )
);

const migrated = (storage: DurableObjectStorage) =>
  Effect.runPromise(
    Effect.void.pipe(
      Effect.provide(AgentStorage.layer(storage).pipe(Layer.orDie))
    )
  );

const seededBeforeOrigin = (storage: DurableObjectStorage) =>
  Effect.runPromise(
    Effect.gen(function* seedEffect() {
      const { database } = yield* AgentStorage;
      yield* database.run(
        sql`INSERT INTO pending_approvals (pending_approval_id, position, turn_event_id, tool_call_id, tool_name, frozen_input, summary, state, created_at, expires_at) VALUES ('old', 1, 'turn', 'call-old', 'send_text', '{}', 'Send', 'pending', '2026-01-01T00:00:00.000Z', '2100-01-01T00:00:00.000Z')`
      );
    }).pipe(
      Effect.provide(
        AgentStorage.layer(storage, {
          migrations: migrationsBeforeOrigin,
        }).pipe(Layer.orDie)
      )
    )
  );

describe("the Pending Approval origin migration", () => {
  it("reads existing Pending Approvals as the Owner message Burst origin", async () => {
    const agent = await agentOf(await addOwner(9384));

    const { before, after } = await runInDurableObject(
      agent,
      async (_instance, state) => {
        const rowsNow = () =>
          state.storage.sql.exec("SELECT * FROM pending_approvals").toArray();
        await seededBeforeOrigin(state.storage);
        const seeded = rowsNow();
        await migrated(state.storage);
        return { before: seeded, after: rowsNow() };
      }
    );

    expect(before[0]).not.toHaveProperty("origin");
    expect(after).toEqual([
      {
        ...before[0],
        origin: encodeApprovalOrigin(ownerMessageBurstOrigin),
        proposal: null,
        selected_choice: null,
        risk_class: null,
        short_line: null,
        channel: "telegram",
        owner_details: null,
        answer_labels: null,
        target_fingerprint: null,
      },
    ]);
  });
});
