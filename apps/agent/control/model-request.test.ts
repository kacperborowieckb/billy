import { describe, expect, it } from "vitest";

import {
  modelRequestOfAnthropic,
  modelRequestOfChatCompletion,
  renderModelRequest,
} from "./model-request.ts";

const expectedLines = [
  "Model request of the newest Turn: model fake-model, 4 rows",
  'System: "You are Billy."',
  'Row 1 user: text "keep: milk"',
  'Row 2 assistant: tool call capture_note {"text":"milk"}',
  'Row 3 user: tool result "kept"',
  'Row 4 assistant: text "Kept: milk"',
];

describe("renderModelRequest", () => {
  it("prints each row of an Anthropic request", () => {
    const request = modelRequestOfAnthropic({
      model: "fake-model",
      system: [{ type: "text", text: "You are Billy." }],
      messages: [
        { role: "user", content: "keep: milk" },
        {
          role: "assistant",
          content: [
            {
              type: "tool_use",
              id: "call-1",
              name: "capture_note",
              input: { text: "milk" },
            },
          ],
        },
        {
          role: "user",
          content: [
            { type: "tool_result", tool_use_id: "call-1", content: "kept" },
          ],
        },
        {
          role: "assistant",
          content: [{ type: "text", text: "Kept: milk" }],
        },
      ],
    });

    expect(renderModelRequest(request)).toStrictEqual(expectedLines);
  });

  it("prints each row of a Chat Completions request", () => {
    const request = modelRequestOfChatCompletion({
      model: "fake-model",
      messages: [
        { role: "system", content: "You are Billy." },
        { role: "user", content: [{ type: "text", text: "keep: milk" }] },
        {
          role: "assistant",
          content: null,
          tool_calls: [
            {
              id: "call-1",
              type: "function",
              function: { name: "capture_note", arguments: '{"text":"milk"}' },
            },
          ],
        },
        { role: "tool", tool_call_id: "call-1", content: "kept" },
        { role: "assistant", content: "Kept: milk" },
      ],
    });

    expect(renderModelRequest(request)).toStrictEqual(
      expectedLines.map((line) =>
        line.startsWith("Row 3") ? 'Row 3 tool: tool result "kept"' : line
      )
    );
  });

  it("says when the agent called no model", () => {
    expect(renderModelRequest(undefined)).toStrictEqual([
      "Model request of the newest Turn: none, the agent called no model",
    ]);
  });
});
