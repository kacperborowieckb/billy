import { describe, expect, it } from "vitest";

import {
  codeStatusTextOf,
  withoutCodeStatuses,
} from "../../src/personal-agent/code-status-text.ts";
import { holdsOnlyStubs } from "../../src/personal-agent/stub-reply.ts";

const status = codeStatusTextOf("Proposal lJKip7x0 (offer_form): withdrawn");

const olderStatus =
  "(Card status that code wrote, not you: Proposal lJKip7x0 (offer_form): withdrawn)";

describe("A card status in the text of a reply", () => {
  it.each([
    ["at the end", `A new form comes.${status}`, "A new form comes."],
    [
      "in the older form",
      `A new form comes.${olderStatus}`,
      "A new form comes.",
    ],
    ["in the middle", `One. ${status} Two.`, "One. Two."],
    ["between two words", `One${status}two`, "One two"],
    ["on its own line", `One.\n${status}\nTwo.`, "One.\nTwo."],
    ["at the start", `${status}\nOne.`, "One."],
    ["two times", `${status} One. ${status}`, "One."],
    [
      "with an open bracket in it",
      `One. ${codeStatusTextOf("Approval for a note :(: rejected")}\n1) Two.`,
      "One.\n1) Two.",
    ],
    ["with no end", `One. ${status.slice(0, -1)}\nTwo.`, "One.\nTwo."],
  ])("is left out %s", (_place, text, rest) => {
    expect(withoutCodeStatuses(text)).toBe(rest);
    expect(holdsOnlyStubs(text)).toBe(false);
  });

  it.each([
    "The booking card (withdrawn a minute ago) is closed.",
    "  The card status (it waits for your tap) is open.\n",
    "",
  ])("leaves a normal reply as it is: %j", (text) => {
    expect(withoutCodeStatuses(text)).toBe(text);
  });

  it("counts as no reply when it is the only text", () => {
    expect(withoutCodeStatuses(status)).toBe("");
    expect(holdsOnlyStubs(status)).toBe(true);
    expect(holdsOnlyStubs(`${status}\n${olderStatus}`)).toBe(true);
  });
});
