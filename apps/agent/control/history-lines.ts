import { compactionLines } from "./compaction-lines.ts";
import type { FakeModelCall } from "./fake-model-call.ts";

export const historyLines = (
  calls: readonly FakeModelCall[],
  compactionOptions: readonly (number | undefined)[]
) =>
  compactionOptions.some((option) => option !== undefined)
    ? compactionLines(calls)
    : [];
