import type { ModelMessage } from "ai";
import { describe, expect, it } from "vitest";

import {
  forgottenMessageOf,
  forgottenStoredMessageOf,
} from "../../src/forget/forgotten-message.ts";

const call = (toolCallId: string) =>
  ({
    type: "tool-call",
    toolCallId,
    toolName: "work_log",
    input: { op: "list", subjectId: "secret-id" },
  }) as const;

const result = (toolCallId: string) =>
  ({
    type: "tool-result",
    toolCallId,
    toolName: "work_log",
    output: { type: "json", value: { entries: "secret text" } },
  }) as const;

const idsOf = ({ content }: ModelMessage) =>
  typeof content === "string"
    ? []
    : content.flatMap((part) =>
        "toolCallId" in part ? [part.toolCallId] : []
      );

describe("a forgotten message", () => {
  it.each<{ kind: string; message: ModelMessage }>([
    {
      kind: "parallel calls with a text and a thought",
      message: {
        role: "assistant",
        content: [
          { type: "reasoning", text: "secret thought" },
          { type: "text", text: "secret text" },
          call("call-1"),
          call("call-2"),
        ],
      },
    },
    {
      kind: "parallel results",
      message: { role: "tool", content: [result("call-1"), result("call-2")] },
    },
  ])("of $kind keeps its role and call ids, and no content", ({ message }) => {
    const forgotten = forgottenMessageOf(message);

    expect(forgotten.role).toBe(message.role);
    expect(idsOf(forgotten)).toEqual(["call-1", "call-2"]);
    expect(JSON.stringify(forgotten)).not.toContain("secret");
  });

  it.each(["user", "assistant"] as const)(
    "of the %s with text only is the Stub text",
    (role) => {
      expect(
        forgottenMessageOf({
          role,
          content: [{ type: "text", text: "secret text" }],
        })
      ).toEqual({ role, content: "Forgotten" });
    }
  );

  it("of a failed call stays failed, and an invented tool name goes", () => {
    expect(
      forgottenMessageOf({
        role: "tool",
        content: [
          {
            type: "tool-result",
            toolCallId: "call-1",
            toolName: "Secret lease 2026",
            output: { type: "error-text", value: "secret text" },
          },
        ],
      })
    ).toEqual({
      role: "tool",
      content: [
        {
          type: "tool-result",
          toolCallId: "call-1",
          toolName: "unknown_tool",
          output: { type: "error-text", value: "Forgotten" },
        },
      ],
    });
  });

  it("that cannot be read is the Stub text, so it does not stop the Forget", () => {
    expect(forgottenStoredMessageOf("secret text")).toBe(
      '{"role":"assistant","content":"Forgotten"}'
    );
  });
});
