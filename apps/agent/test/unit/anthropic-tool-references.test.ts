import type { LanguageModelMiddleware } from "ai";
import { describe, expect, it } from "vitest";

import { anthropicToolReferences } from "../../src/model-gateway/anthropic-tool-references.ts";

type Prompt = Parameters<
  NonNullable<LanguageModelMiddleware["transformParams"]>
>[0]["params"]["prompt"];

const deferred = (name: string) => ({
  type: "function" as const,
  name,
  inputSchema: { type: "object" as const },
  providerOptions: { anthropic: { deferLoading: true } },
});

const owner = (text: string): Prompt[number] => ({
  role: "user",
  content: [{ type: "text", text }],
});

const callOf = (
  toolName: string,
  toolCallId: string,
  value: string | { loaded: { tool: string; by: string }[] }
): Prompt => [
  {
    role: "assistant",
    content: [{ type: "tool-call", toolCallId, toolName, input: {} }],
  },
  {
    role: "tool",
    content: [
      {
        type: "tool-result",
        toolCallId,
        toolName,
        output:
          typeof value === "string"
            ? { type: "text", value }
            : { type: "json", value },
      },
    ],
  },
];

const pagesCall = callOf("billy_pages", "call-old", "stored");

const loadedPages = callOf("load_tools", "call-load", {
  loaded: [{ tool: "billy_pages", by: "name" }],
});

const promptAfter = async (prompt: Prompt) => {
  const params = { prompt, tools: [deferred("billy_pages")] };
  const changed = await anthropicToolReferences.transformParams?.({
    type: "generate",
    params,
    model: {} as never,
  });
  return changed?.prompt ?? [];
};

const referenceToPages = {
  type: "custom",
  providerOptions: {
    anthropic: { type: "tool-reference", toolName: "billy_pages" },
  },
};

describe("a call of a Deferred tool in the history that has no load before it", () => {
  it("gets a load in front, one time, so the definition is there from the first step", async () => {
    const history = [owner("a page"), ...pagesCall, ...pagesCall];

    const prompt = await promptAfter([...history, owner("another page")]);

    expect(prompt).toHaveLength(history.length + 3);
    expect(prompt.slice(1, 3)).toMatchObject([
      {
        role: "assistant",
        content: [
          {
            type: "tool-call",
            toolName: "load_tools",
            input: { names: ["billy_pages"] },
          },
        ],
      },
      {
        role: "tool",
        content: [{ output: { type: "content", value: [referenceToPages] } }],
      },
    ]);
    expect(prompt.slice(3)).toEqual([
      ...pagesCall,
      ...pagesCall,
      owner("another page"),
    ]);
  });

  it("keeps the same start of the request at each step of the Turn, so the cache holds", async () => {
    const asked = [owner("a page"), ...pagesCall, owner("another page")];

    const first = await promptAfter(asked);
    const second = await promptAfter([...asked, ...pagesCall]);

    expect(second.slice(0, first.length)).toEqual(first);
    expect(second).toHaveLength(first.length + 2);
  });

  it("gets no load when the history has one, when the call is of this Turn, or when the tool is not deferred", async () => {
    const loadedEarlier = await promptAfter([
      owner("a page"),
      ...loadedPages,
      ...pagesCall,
      owner("another page"),
    ]);
    const ofThisTurn = await promptAfter([owner("a page"), ...pagesCall]);
    const ofCoreTool = await promptAfter([
      owner("a word"),
      ...callOf("react", "call-react", "done"),
      owner("another word"),
    ]);

    expect(loadedEarlier).toHaveLength(6);
    expect(ofThisTurn).toHaveLength(3);
    expect(ofCoreTool).toHaveLength(4);
  });
});
