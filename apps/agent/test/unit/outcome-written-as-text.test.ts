import { describe, expect, it } from "vitest";

import { reactionChoices } from "../../src/channels/reactions.ts";
import { outcomeWrittenIn } from "../../src/personal-agent/outcome-written-as-text.ts";
import { reactToolName } from "../../src/personal-agent/react-tool.ts";
import { staySilentToolName } from "../../src/personal-agent/stay-silent-tool.ts";

const defaultReaction = "👍";

const written = (text: string) => outcomeWrittenIn(text, defaultReaction);

const reaction = (emoji: string) => ({
  name: reactToolName,
  input: { emoji },
});

describe("The outcome tool that a reply names", () => {
  it.each(reactionChoices)("is react with the allowed reaction %s", (emoji) => {
    expect(written(`react ${emoji}`)).toEqual(reaction(emoji));
  });

  it.each([
    ["react", "👍"],
    ["`react`", "👍"],
    ["**react**", "👍"],
    ["_react_", "👍"],
    ["~~react~~", "👍"],
    ["react.", "👍"],
    ["react🔥", "🔥"],
    ["🔥 react", "🔥"],
    ["react 🔥🚀", "🔥"],
    ["react 🇵🇱", "🇵🇱"],
    ["react 👍🏽", "👍🏽"],
  ])("is react for %s, with %s", (text, emoji) => {
    expect(written(text)).toEqual(reaction(emoji));
  });

  it.each([
    "stay_silent",
    "`stay_silent`",
    "__stay_silent__",
    "stay_silent 🔥",
  ])("is stay_silent for %s", (text) => {
    expect(written(text)).toEqual({ name: staySilentToolName, input: {} });
  });

  it.each([
    "",
    "🔥",
    "React",
    "react?",
    "react 18",
    "re🔥act",
    "react to it",
    "They react to light.",
    "capture_note",
  ])("is none for %s", (text) => {
    expect(written(text)).toBeUndefined();
  });

  it("reads a long run of emojis with a word after it as text", () => {
    expect(written(`react ${"👨‍💻".repeat(5000)} ok`)).toBeUndefined();
  });
});
