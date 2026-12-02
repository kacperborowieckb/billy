import { Schema } from "effect";
import { describe, expect, it } from "vitest";

import { JournalRecordSchema } from "../../src/journal/journal-record.ts";

const decode = Schema.decodeUnknownSync(JournalRecordSchema);

describe("Journal Entries that were written before the cost Budgets", () => {
  it("still decode a skipped Scheduled Task with its token fields", () => {
    expect(
      decode({
        _tag: "ScheduledTaskSkipped",
        eventId: "event-1",
        scheduleId: "schedule-1",
        dueAt: "2026-11-30T08:00:00.000Z",
        dailyTokenBudget: 200_000,
        tokensSpent: 250_000,
      })
    ).toMatchObject({ tokensSpent: 250_000 });
  });

  it("still decode a fold with the reason token_budget", () => {
    expect(
      decode({
        _tag: "ProactiveMessageFolded",
        eventId: "event-2",
        scheduleId: "schedule-2",
        dueAt: "2026-11-30T08:00:00.000Z",
        openLoopIds: [],
        reason: "token_budget",
      })
    ).toMatchObject({ reason: "token_budget" });
  });
});
