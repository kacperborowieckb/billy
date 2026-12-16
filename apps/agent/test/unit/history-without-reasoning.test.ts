import type { ModelMessage } from "ai";
import { describe, expect, it } from "vitest";

import { historyWithoutReasoning } from "../../src/personal-agent/history-without-reasoning.ts";
import { settingsToolName } from "../../src/settings/settings-names.ts";

const signed = { anthropic: { signature: "signed-for-an-older-prefix" } };

const ownerText: ModelMessage = {
  role: "user",
  content: "My time zone is Europe/Warsaw.",
};

const thinkingThenCall: ModelMessage = {
  role: "assistant",
  content: [
    { type: "reasoning", text: "", providerOptions: signed },
    {
      type: "tool-call",
      toolCallId: "call-1",
      toolName: settingsToolName,
      input: { op: "time_zone", timeZone: "Europe/Warsaw" },
    },
  ],
};

const onlyThinking: ModelMessage = {
  role: "assistant",
  content: [{ type: "reasoning", text: "", providerOptions: signed }],
};

const reply: ModelMessage = { role: "assistant", content: "got it" };

describe("historyWithoutReasoning", () => {
  it("drops the signed thinking of earlier Turns, keeps the other parts in order, and drops an assistant message that held only thinking", () => {
    expect(
      historyWithoutReasoning([
        ownerText,
        thinkingThenCall,
        onlyThinking,
        reply,
      ])
    ).toStrictEqual([
      ownerText,
      {
        role: "assistant",
        content: [
          {
            type: "tool-call",
            toolCallId: "call-1",
            toolName: settingsToolName,
            input: { op: "time_zone", timeZone: "Europe/Warsaw" },
          },
        ],
      },
      reply,
    ]);
  });

  it("returns a history with no thinking unchanged", () => {
    const history = [ownerText, reply];

    expect(historyWithoutReasoning(history)).toStrictEqual(history);
  });
});
