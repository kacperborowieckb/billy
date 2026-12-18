import { runInDurableObject } from "cloudflare:test";
import { DateTime } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeTelegram, resetFakes } from "./fakes.ts";
import { agentOf } from "./mcp-approval-flow.ts";
import { longWait, ownerWithRoutine, sqlIn } from "./routine-flow.ts";

beforeEach(() => {
  resetFakes();
});

const checkInWriteBacksOf = (ownerId: string) =>
  sqlIn<{ trust_level: string }>(
    ownerId,
    "SELECT trust_level FROM conversation_messages WHERE kind = 'write_back' AND event_id IN (SELECT event_id FROM inbox_events WHERE kind = 'ScheduleFired')"
  );

const fireDueSchedules = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.fireDueSchedules().catch(() => "stopped before the Write-back")
  );

describe(
  "the Write-back of a Check-in for an untrusted Routine",
  { timeout: 30_000 },
  () => {
    it("is untrusted when recovery after a reset between the send and the Write-back writes it", async () => {
      const ownerId = await ownerWithRoutine(103_601);
      await sqlIn(ownerId, "UPDATE routines SET trust_level = 'untrusted'");
      await sqlIn(
        ownerId,
        "CREATE TRIGGER stop_before_write_back BEFORE INSERT ON conversation_messages WHEN NEW.kind = 'write_back' BEGIN SELECT RAISE(ABORT, 'reset'); END"
      );
      await sqlIn(
        ownerId,
        "UPDATE schedules SET next_due_at = ? WHERE action = 'check_in'",
        DateTime.formatIso(
          DateTime.subtract(DateTime.nowUnsafe(), { seconds: 5 })
        )
      );
      const sentBefore = fakeTelegram.sent.length;

      await fireDueSchedules(ownerId);
      await vi.waitFor(
        () => expect(fakeTelegram.sent.length).toBe(sentBefore + 2),
        longWait
      );
      await scheduler.wait(500);
      expect(await checkInWriteBacksOf(ownerId)).toEqual([]);

      await sqlIn(ownerId, "DROP TRIGGER stop_before_write_back");
      await fireDueSchedules(ownerId);

      await vi.waitFor(
        async () =>
          expect(await checkInWriteBacksOf(ownerId)).toEqual([
            { trust_level: "untrusted" },
          ]),
        longWait
      );
      expect(fakeTelegram.sent.length).toBe(sentBefore + 2);
    });
  }
);
