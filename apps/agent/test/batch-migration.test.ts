import { env, runInDurableObject } from "cloudflare:test";
import { sql } from "drizzle-orm";
import { Effect, Layer } from "effect";
import { vi, describe, expect, it } from "vitest";

import { pendingApprovals } from "../src/approval/pending-approvals-schema.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { AgentStorage } from "../src/personal-agent/agent-storage.ts";
import personalAgentMigrations from "../src/personal-agent/migrations/migrations.js";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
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
  pressApprove,
  waitForSentAfter,
} from "./mcp-approval-flow.ts";
import { addOwner } from "./telegram-requests.ts";

const batchMigration = "20261203153244_batch_approvals";

const channelColumnMigration = "20261204154334_channel_seam";

const cardDetailsMigration = "20261207093146_approval_card_details";

const targetFingerprintMigration = "20261207121542_approval_target_fingerprint";

const messageCopiesMigration = "20261208082857_approval_message_copies";

const lineSelectionMigration = "20261208092745_approval_line_selection";

const reminderMigration = "20261208094654_approval_reminder";
const callClassMigration = "20261208140102_approval_call_class";

const recordIdsMigration = "20261224081432_approval_record_ids";

const migrationsBefore = Object.fromEntries(
  Object.entries(personalAgentMigrations.migrations).filter(
    ([name]) => name < batchMigration
  )
);

const seededBefore = (storage: DurableObjectStorage) =>
  Effect.runPromise(
    Effect.gen(function* seedEffect() {
      const { database } = yield* AgentStorage;
      yield* database.run(
        sql`INSERT INTO pending_approvals (pending_approval_id, position, turn_event_id, tool_call_id, tool_name, frozen_input, summary, trust_level, state, created_at, expires_at, channel_message_id, origin) VALUES ('approval', 1, 'turn', 'call-1', 'send_text', '{"a":1}', 'Send', 'owner', 'pending', '2026-01-01T00:00:00.000Z', '2100-01-01T00:00:00.000Z', '7', '{"_tag":"OwnerMessageBurst"}')`
      );
      yield* database.run(
        sql`INSERT INTO pending_approvals (pending_approval_id, kind, position, turn_event_id, tool_call_id, state, created_at, expires_at, proposal) VALUES ('proposal', 'choice_proposal', 2, 'turn', 'call-2', 'pending', '2026-01-01T00:00:00.000Z', '2100-01-01T00:00:00.000Z', '{"choices":[]}')`
      );
    }).pipe(
      Effect.provide(
        AgentStorage.layer(storage, { migrations: migrationsBefore }).pipe(
          Layer.orDie
        )
      )
    )
  );

const insertAfterMigration = (
  storage: DurableObjectStorage,
  values: typeof pendingApprovals.$inferInsert
) =>
  Effect.runPromise(
    AgentStorage.pipe(
      Effect.flatMap(({ database }) =>
        database.insert(pendingApprovals).values(values)
      ),
      Effect.provide(AgentStorage.layer(storage).pipe(Layer.orDie)),
      Effect.match({
        onFailure: () => "refused",
        onSuccess: () => "stored",
      })
    )
  );

const batchRow = (pendingApprovalId: string, position: number) =>
  ({
    pendingApprovalId,
    kind: "batch",
    position,
    turnEventId: "turn",
    toolCallId: `call-${position}`,
    state: "pending",
    createdAt: "2026-01-01T00:00:00.000Z",
    expiresAt: "2100-01-01T00:00:00.000Z",
    proposal: '{"choices":[{"name":"Batch","actions":[]}]}',
  }) satisfies typeof pendingApprovals.$inferInsert;

describe("the Batch migration", () => {
  it("keeps every stored Pending Approval, stores a Batch, and refuses a Batch with no calls or with a tool", async () => {
    const agent = await personalAgentFor(
      env.PERSONAL_AGENT,
      OwnerIdSchema.make(await addOwner(100_701))
    );

    const result = await runInDurableObject(agent, async (_instance, state) => {
      const rowsNow = () =>
        state.storage.sql
          .exec(
            "SELECT pending_approval_id, kind, state, tool_name FROM pending_approvals ORDER BY position"
          )
          .toArray();
      await seededBefore(state.storage);
      const before = rowsNow();
      const stored = await insertAfterMigration(
        state.storage,
        batchRow("batch", 3)
      );
      const withoutCalls = await insertAfterMigration(state.storage, {
        ...batchRow("empty", 4),
        proposal: null,
      });
      const withTool = await insertAfterMigration(state.storage, {
        ...batchRow("tooled", 5),
        toolName: "send_text",
      });
      return { before, stored, withoutCalls, withTool, after: rowsNow() };
    });

    expect(result.stored).toBe("stored");
    expect(result.withoutCalls).toBe("refused");
    expect(result.withTool).toBe("refused");
    expect(result.after).toEqual([
      ...result.before,
      {
        pending_approval_id: "batch",
        kind: "batch",
        state: "pending",
        tool_name: null,
      },
    ]);
  });
});

describe("a Pending Approval of one call that the Batch migration rebuilt", () => {
  it("runs its stored input once, on one tap and not on a second", async () => {
    resetFakes();
    const { ownerId, approval } = await askForCall(
      100_702,
      mcpCallOf("test_server", "create_page", { title: "Before" })
    );
    const statements = [
      batchMigration,
      channelColumnMigration,
      cardDetailsMigration,
      targetFingerprintMigration,
      messageCopiesMigration,
      lineSelectionMigration,
      reminderMigration,
      callClassMigration,
      recordIdsMigration,
    ]
      .flatMap((migration) =>
        String(personalAgentMigrations.migrations[migration]).split(
          "--> statement-breakpoint"
        )
      )
      .filter(
        (statement) =>
          !(
            statement.includes("PRAGMA") ||
            statement.includes("inbox_events` ADD")
          )
      );
    await runInDurableObject(await agentOf(ownerId), (_, state) => {
      state.storage.sql.exec(
        "ALTER TABLE `pending_approvals` ADD `risk_class` text"
      );
      state.storage.sql.exec(
        "ALTER TABLE `pending_approvals` DROP COLUMN `call_class`"
      );
      for (const statement of statements) {
        state.storage.sql.exec(statement);
      }
    });
    scriptModel([{ say: "The page is created." }]);

    const sentBefore = fakeTelegram.sent.length;
    const modelCallsBefore = fakeModel.doGenerateCalls.length;
    await pressApprove(100_702, approval);
    await waitForSentAfter(sentBefore);
    await pressApprove(100_702, approval);
    await vi.waitFor(() =>
      expect(fakeTelegram.pressAnswers.at(-1)?.text).toBe(
        "This was already answered"
      )
    );

    expect(fakeMcpServer.calls).toEqual([
      { tool: "create_page", arguments: { title: "Before" } },
    ]);
    expect(fakeModel.doGenerateCalls).toHaveLength(modelCallsBefore + 1);
    const rows = await approvalsOf(ownerId);
    expect(rows.map((row) => [row["kind"], row.state])).toEqual([
      ["approval", "executed"],
    ]);
  });
});
