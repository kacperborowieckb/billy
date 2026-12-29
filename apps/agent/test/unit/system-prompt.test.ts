import { describe, expect, it } from "vitest";

import { defaultBehaviorConfig } from "../../src/behavior/behavior-config.ts";
import { noTools } from "../../src/model-gateway/agent-tool.ts";
import { systemPrompt } from "../../src/personal-agent/system-prompt.ts";
import {
  restorablePreferenceKeys,
  UndoInverseSchema,
} from "../../src/receipt/undo-inverse.ts";
import { undoableChangeWords } from "../../src/receipt/undoable-change-words.ts";

const prompt = systemPrompt({
  behavior: defaultBehaviorConfig,
  tools: noTools,
  instructions: ["The instruction of this Turn kind."],
});

const declaredUndoKinds = UndoInverseSchema.members.flatMap((member) => {
  const tag = member.fields._tag.schema.literal;
  return tag === "RestorePreference" ? restorablePreferenceKeys : [tag];
});

const undoableChangesOfPrompt = () =>
  /These changes can be undone: (?<list>[^.]+)\./u
    .exec(prompt)
    ?.groups?.list?.split("; ") ?? [];

describe("the undoable changes in the system prompt", () => {
  it("names each change that the code can undo", () => {
    const words: Partial<Record<string, string>> = undoableChangeWords;
    expect(undoableChangesOfPrompt().toSorted()).toStrictEqual(
      declaredUndoKinds.map((kind) => words[kind] ?? kind).toSorted()
    );
  });
});
