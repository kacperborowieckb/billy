import { Schema } from "effect";
import { describe, expect, it } from "vitest";

import { JournalRecordSchema } from "../../src/journal/journal.ts";

const decode = Schema.decodeUnknownSync(
  Schema.fromJsonString(JournalRecordSchema)
);

const rule = {
  eventId: "turn-event",
  allowRuleId: "approval-1",
  catalogId: "notion",
  tool: "notion-create-pages",
};

describe("a Journal Entry that an allow rule left", () => {
  it.each([
    {
      ...rule,
      _tag: "AllowRuleStarted",
      expiresAt: "2026-11-28T10:30:00.000Z",
    },
    { ...rule, _tag: "AllowRuleEnded", reason: "expired" },
  ])("of the kind $_tag still reads", (stored) => {
    expect(decode(JSON.stringify(stored))).toEqual(stored);
  });

  it.each([
    {
      _tag: "McpToolCalled",
      eventId: "turn-event",
      catalogId: "notion",
      tool: "notion-create-pages",
      riskClass: "needsApproval",
      status: "done",
    },
    {
      _tag: "AutoReviewed",
      eventId: "turn-event",
      toolName: "call_mcp_tool",
      answer: "allow",
    },
  ])("keeps the rule of a $_tag call that ran under one", (current) => {
    const stored = { ...current, allowRuleId: "approval-1" };

    expect(decode(JSON.stringify(stored))).toEqual(stored);
  });
});
