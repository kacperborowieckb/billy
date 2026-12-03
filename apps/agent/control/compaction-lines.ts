import { Option } from "effect";

import { fakeCompactionInputOf } from "./fake-compaction.ts";
import type { FakeModelCall } from "./fake-model-call.ts";

const compactionLine = ({ messages, usage }: FakeModelCall, index: number) => {
  const input = fakeCompactionInputOf(
    messages.map(({ role, text }) => ({ role, content: text }))
  );
  const request = Option.match(input, {
    onNone: () => "an unreadable request",
    onSome: ({ summaryTarget, earlierSummary, chat }) =>
      `summary target ${summaryTarget} tokens, ${earlierSummary === null ? "no earlier Summary" : "an earlier Summary"}, ${chat.length} chat messages`,
  });
  return `Compaction call ${index + 1}: ${request}; the fake model answered with ${usage.outputTokens} output tokens`;
};

export const compactionLines = (calls: readonly FakeModelCall[]) => {
  const compactions = calls.filter(({ purpose }) => purpose === "compaction");
  return compactions.length === 0
    ? ["Compaction calls: none"]
    : compactions.map(compactionLine);
};
