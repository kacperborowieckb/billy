import { Option } from "effect";
import { describe, expect, it } from "vitest";

import type { CompactionBlock } from "../../src/personal-agent/compaction-block.ts";
import {
  compactionInput,
  tracedCompactionInput,
} from "../../src/personal-agent/compaction-prompt.ts";
import { removedFromTrace } from "../../src/tracing/read-tool-trace.ts";
import { searchWebToolName } from "../../src/web-search/web-search-names.ts";

const blockWith = (chat: CompactionBlock["chat"]): CompactionBlock => ({
  previousSummary: Option.none(),
  chat,
  trustLevel: "owner",
  sourceConnections: [],
  lastCompactedSequence: 1,
});

const question = { role: "user" as const, content: "Any flat?" };

describe("The traced input of a Compaction", () => {
  it("has no query of a Web Search in the chat", () => {
    const { content } = tracedCompactionInput(
      blockWith([
        question,
        {
          role: "assistant",
          content: [
            {
              type: "tool-call",
              toolCallId: "call-1",
              toolName: searchWebToolName,
              input: { query: "flats near the park" },
            },
          ],
        },
      ]),
      900
    );

    expect(content).toContain("Any flat?");
    expect(content).toContain(removedFromTrace);
    expect(content).not.toContain("near the park");
  });

  it("is the sent input when the chat has nothing to remove", () => {
    const block = blockWith([question]);

    expect(tracedCompactionInput(block, 900)).toEqual(
      compactionInput(block, 900)
    );
  });
});
