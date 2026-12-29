import { describe, expect, it } from "vitest";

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
  it.each([
    ["react", "👍"],
    ["`react`", "👍"],
    ["react🔥", "🔥"],
    ["🔥 react", "🔥"],
    ["react 🇵🇱", "🇵🇱"],
  ])("is react for %s, with %s", (text, emoji) => {
    expect(written(text)).toEqual(reaction(emoji));
  });

  it.each(["stay_silent", "stay_silent 🔥"])(
    "is stay_silent for %s",
    (text) => {
      expect(written(text)).toEqual({ name: staySilentToolName, input: {} });
    }
  );

  it.each(["🔥", "react 18", "react to it", "They react to light.", "notes"])(
    "is none for %s",
    (text) => {
      expect(written(text)).toBeUndefined();
    }
  );

  it("reads a long run of emojis with a word after it as text", () => {
    expect(written(`react ${"👨‍💻".repeat(5000)} ok`)).toBeUndefined();
  });
});
