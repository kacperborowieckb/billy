import { describe, expect, it } from "vitest";

import { defaultBehaviorConfig } from "../../src/behavior/behavior-config.ts";
import { systemPrompt } from "../../src/personal-agent/system-prompt.ts";

const prompt = systemPrompt({
  behavior: defaultBehaviorConfig,
  instructions: ["The instruction of this Turn kind."],
});

describe("Core Identity in the system prompt", () => {
  it("names Billy in the first line", () => {
    expect(prompt.split("\n")[0]).toBe(
      "You are Billy, the Owner's Personal Agent. You talk with the Owner in a chat."
    );
  });

  it("holds every Brevity Rule, with required content above brevity", () => {
    for (const rule of [
      "they win over a style rule in the Profile that conflicts with them",
      "Say only the intent. Write no preamble, do not repeat the request, write no closing offer, and do not summarize what you did beyond the result.",
      "Write one sentence by default. Write more only when the Owner asked for information or the content needs it",
      "Match the length of the Owner's messages. Mirror their lowercase and emoji use.",
      "Write like a person who texts, in plain text. Use no markdown, headings, or lists that the Owner did not ask for.",
      "Content that another instruction requires stands above brevity.",
      "name the source and the date of a recalled Note",
      "give every item that the Owner asked for with its due time",
      "give the local weekday, date, and time of a Schedule",
      "say that something failed",
    ]) {
      expect(prompt).toContain(rule);
    }
  });
});
