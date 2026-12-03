import type { ModelMessage } from "ai";
import { Option } from "effect";

import type { CompactionBlock } from "./compaction-block.ts";
import { summaryEndLabel, summaryLabel } from "./context-labels.ts";

const summaryProsePrefix = `${summaryLabel}\n`;

const withoutPrefix = (text: string, prefix: string) =>
  text.startsWith(prefix) ? text.slice(prefix.length) : text;

const withoutSuffix = (text: string, suffix: string) =>
  text.endsWith(suffix) ? text.slice(0, -suffix.length) : text;

export const summaryProseOf = ({ content }: ModelMessage) => {
  if (typeof content === "string") {
    return withoutSuffix(
      withoutPrefix(content, summaryProsePrefix),
      `\n${summaryEndLabel}`
    );
  }
  const [prose] = content;
  return prose?.type === "text"
    ? withoutPrefix(prose.text, summaryProsePrefix)
    : JSON.stringify(content);
};

export const compactionInput = (
  block: CompactionBlock,
  summaryTarget: number
): ModelMessage => ({
  role: "user",
  content: JSON.stringify({
    summaryTarget,
    earlierSummary: block.previousSummary.pipe(
      Option.map(summaryProseOf),
      Option.getOrNull
    ),
    chat: block.messages,
  }),
});

export const summaryMessage = (
  prose: string,
  openItems: string
): ModelMessage => ({
  role: "user",
  content: [
    { type: "text", text: `${summaryProsePrefix}${prose}` },
    { type: "text", text: `${openItems}\n${summaryEndLabel}` },
  ],
});
