import { env, runInDurableObject } from "cloudflare:test";
import { sql } from "drizzle-orm";
import { Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";

import { pendingApprovals } from "../src/approval/pending-approvals-schema.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { AgentStorage } from "../src/personal-agent/agent-storage.ts";
import personalAgentMigrations from "../src/personal-agent/migrations/migrations.js";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { addOwner } from "./telegram-requests.ts";

const choiceProposalMigration = "20261130171835_choice_proposals";

const migrationsBefore = Object.fromEntries(
  Object.entries(personalAgentMigrations.migrations).filter(
    ([name]) => name < choiceProposalMigration
  )
);

const seededBefore = (storage: DurableObjectStorage) =>
  Effect.runPromise(
    Effect.gen(function* seedEffect() {
      const { database } = yield* AgentStorage;
      yield* database.run(
        sql`INSERT INTO pending_approvals (pending_approval_id, position, turn_event_id, tool_call_id, tool_name, frozen_input, summary, trust_level, state, created_at, expires_at, channel_message_id, result, reviewer_reason, expected_fingerprint, owner_summary, origin) VALUES ('approval', 1, 'turn', 'call-1', 'send_text', '{"a":1}', 'Send', 'owner', 'failed', '2026-01-01T00:00:00.000Z', '2100-01-01T00:00:00.000Z', '7', 'No', 'Why', 'print', 'Owner line', '{"_tag":"SideSessionRun","runEventId":"turn"}')`
      );
      yield* database.run(
        sql`INSERT INTO pending_approvals (pending_approval_id, kind, position, turn_event_id, tool_call_id, tool_name, frozen_input, summary, state, created_at, expires_at, server_question, server_answer) VALUES ('question', 'server_question', 2, 'turn', 'call-2', 'call_mcp_tool', '{}', 'Ask', 'executed', '2026-01-01T00:00:00.000Z', '2100-01-01T00:00:00.000Z', '{}', '{}')`
      );
    }).pipe(
      Effect.provide(
        AgentStorage.layer(storage, { migrations: migrationsBefore }).pipe(
          Layer.orDie
        )
      )
    )
  );

const migratedFully = (storage: DurableObjectStorage) =>
  Effect.runPromise(
    Effect.void.pipe(
      Effect.provide(AgentStorage.layer(storage).pipe(Layer.orDie))
    )
  );

const proposalWithoutOffer = (storage: DurableObjectStorage) =>
  Effect.runPromise(
    AgentStorage.pipe(
      Effect.flatMap(({ database }) =>
        database.insert(pendingApprovals).values({
          pendingApprovalId: "broken",
          kind: "choice_proposal",
          position: 3,
          turnEventId: "turn",
          toolCallId: "call-3",
          state: "pending",
          createdAt: "2026-01-01T00:00:00.000Z",
          expiresAt: "2100-01-01T00:00:00.000Z",
        })
      ),
      Effect.provide(AgentStorage.layer(storage).pipe(Layer.orDie)),
      Effect.match({
        onFailure: () => "refused",
        onSuccess: () => "stored",
      })
    )
  );

describe("the choice Proposal migration", () => {
  it("keeps every stored Pending Approval and refuses a Proposal with no offer", async () => {
    const agent = await personalAgentFor(
      env.PERSONAL_AGENT,
      OwnerIdSchema.make(await addOwner(8890))
    );

    const { before, after, broken } = await runInDurableObject(
      agent,
      async (_instance, state) => {
        const rowsNow = () =>
          state.storage.sql
            .exec("SELECT * FROM pending_approvals ORDER BY position")
            .toArray();
        await seededBefore(state.storage);
        const seeded = rowsNow();
        await migratedFully(state.storage);
        const migrated = rowsNow();
        return {
          before: seeded,
          after: migrated,
          broken: await proposalWithoutOffer(state.storage),
        };
      }
    );

    expect(after).toEqual(
      before.map((row) => ({
        ...row,
        proposal: null,
        selected_choice: null,
        risk_class: null,
        short_line: null,
        channel: "telegram",
        owner_details: null,
        answer_labels: null,
        target_fingerprint: null,
      }))
    );
    expect(broken).toBe("refused");
  });
});
