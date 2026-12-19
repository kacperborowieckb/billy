import { Effect } from "effect";

import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import type { FakeModelCall } from "./fake-model-call.ts";
import { waitUntilCountExceeds, waitUntilQuiet } from "./wait-until-quiet.ts";

const startLimitMillis = 5000;
const quietMillis = 500;

const startsCompaction = (historyTokens: number | undefined) =>
  historyTokens !== undefined &&
  historyTokens > defaultBehaviorConfig.compactionHistoryTokenLimit;

const compactsEarlierGroups = (longChatGroupIndex: number) =>
  longChatGroupIndex > 0;

export const compactionGroupsOf = (
  historyTokens: number | undefined,
  longChatGroupIndex: number
): readonly number[] => {
  if (!startsCompaction(historyTokens) || longChatGroupIndex < 0) {
    return [];
  }
  const compactsLongChat = longChatGroupIndex + 1;
  return compactsEarlierGroups(longChatGroupIndex)
    ? [longChatGroupIndex, compactsLongChat]
    : [compactsLongChat];
};

export const compactionCallsOf = (calls: readonly FakeModelCall[]) =>
  calls.filter(({ purpose }) => purpose === "compaction");

export const waitForCompaction = Effect.fnUntraced(function* waitForCompaction(
  modelCalls: () => readonly FakeModelCall[],
  callsBefore: number
) {
  const count = () => compactionCallsOf(modelCalls()).length;
  const started = yield* waitUntilCountExceeds({
    count,
    above: callsBefore,
    limitMillis: startLimitMillis,
  });
  yield* waitUntilQuiet({
    count,
    quietMillis,
    limitMillis: startLimitMillis,
  });
  return started
    ? []
    : [
        `No Compaction call came within ${startLimitMillis / 1000} seconds after the Delivery.`,
      ];
});
