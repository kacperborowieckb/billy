import { Effect } from "effect";

import type { FakeModelCall } from "./fake-model-call.ts";
import { waitUntilCountExceeds, waitUntilQuiet } from "./wait-until-quiet.ts";

const startLimitMillis = 5000;
const quietMillis = 500;

export const compactionCallsOf = (calls: readonly FakeModelCall[]) =>
  calls.filter(({ purpose }) => purpose === "compaction");

export const waitForCompaction = Effect.fnUntraced(function* waitForCompaction(
  modelCalls: () => readonly FakeModelCall[],
  callsBefore: number
) {
  const count = () => compactionCallsOf(modelCalls()).length;
  yield* waitUntilCountExceeds({
    count,
    above: callsBefore,
    limitMillis: startLimitMillis,
  });
  yield* waitUntilQuiet({
    count,
    quietMillis,
    limitMillis: startLimitMillis,
  });
});
