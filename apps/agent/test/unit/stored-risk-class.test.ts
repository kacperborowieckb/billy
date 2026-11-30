import { Schema } from "effect";
import { describe, expect, it } from "vitest";

import { JournalRecordSchema } from "../../src/journal/journal.ts";

const RecordJsonSchema = Schema.fromJsonString(JournalRecordSchema);

const storedCall = (riskClass: string) =>
  JSON.stringify({
    _tag: "McpToolCalled",
    eventId: "turn-event",
    catalogId: "notion",
    tool: "notion-create-pages",
    riskClass,
    status: "done",
  });

const decode = Schema.decodeUnknownSync(RecordJsonSchema);
const encode = Schema.encodeSync(RecordJsonSchema);

describe("The Risk Class of a stored Journal Entry", () => {
  it.each(["approve", "needsApproval"])(
    "reads the stored class %s as needsApproval",
    (stored) => {
      expect(decode(storedCall(stored))).toMatchObject({
        riskClass: "needsApproval",
      });
    }
  );

  it("stores the class needsApproval under its new name", () => {
    expect(encode(decode(storedCall("approve")))).toBe(
      storedCall("needsApproval")
    );
  });

  it("refuses a class that no version stored", () => {
    expect(() => decode(storedCall("allow"))).toThrow("riskClass");
  });
});
