import { describe, expect, it } from "vitest";

import { quoted } from "../../src/approval/approval-summary.ts";
import { localDueTimeText } from "../../src/time/local-time-text.ts";

describe("Plain words for an Approval summary", () => {
  it("writes a local due time with its weekday", () => {
    expect(localDueTimeText("2026-11-26T09:00")).toBe("Thu 26 Nov 2026, 09:00");
    expect(localDueTimeText("2027-02-28T23:59")).toBe("Sun 28 Feb 2027, 23:59");
    expect(localDueTimeText("2026-02-30T09:00")).toBe(
      "2026-02-30T09:00 (not a real date and time)"
    );
  });

  it("quotes text exactly, and a quote or a line break in it cannot end the quote", () => {
    expect(quoted("Call\n  Ana ")).toBe(String.raw`"Call\n  Ana "`);
    expect(quoted('B", new text "C')).toBe(String.raw`"B\", new text \"C"`);
  });
});
