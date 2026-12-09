import { Effect } from "effect";
import { z } from "zod";

import { noDecidingValues } from "../src/approval/deciding-values.ts";
import type { TurnTrust } from "../src/approval/turn-trust.ts";
import { agentTool } from "../src/model-gateway/agent-tool.ts";
import { inProcessToolHost } from "../src/model-gateway/in-process-tool-host.ts";
import { untrustedContentOpening } from "../src/notes/note.ts";

const WordInput = z.object({ word: z.string() });

const takesAWord = {
  description: "Take a word",
  inputSchema: WordInput,
  decidingValues: noDecidingValues,
  approvalSummary: {
    isInput: (value: unknown): value is z.infer<typeof WordInput> =>
      WordInput.safeParse(value).success,
    of: ({ word }: z.infer<typeof WordInput>) =>
      Effect.succeed(`Take the word "${word}"`),
  },
};

export const keptWordsKey = "kept-words";

export const jobLikeToolHost = (
  storage: DurableObjectStorage,
  trust: TurnTrust
) => {
  const keep = (word: string) =>
    Effect.sync(() => {
      const kept = storage.kv.get<string[]>(keptWordsKey) ?? [];
      storage.kv.put(keptWordsKey, [...kept, word]);
      return { kept: word };
    });
  return inProcessToolHost({
    tools: {
      keep_word: agentTool({
        ...takesAWord,
        callClass: "Undoable",
        execute: ({ word }) => keep(word),
      }),
      send_word: agentTool({
        ...takesAWord,
        callClass: "Lasting",
        execute: ({ word }) => keep(word),
      }),
      read_page: agentTool({
        ...takesAWord,
        callClass: "Read",
        execute: ({ word }) =>
          Effect.succeed({ page: `${untrustedContentOpening}${word}` }).pipe(
            Effect.delay("10 millis")
          ),
      }),
    },
    turnGate: { trust, approvalMode: "AskOwner" },
  });
};
