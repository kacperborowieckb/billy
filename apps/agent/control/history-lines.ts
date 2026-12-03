import { compactionLines } from "./compaction-lines.ts";
import type { FakeModelCall } from "./fake-model-call.ts";

export const historyLines = ({
  calls,
  compaction,
}: {
  readonly calls: readonly FakeModelCall[];
  readonly compaction: boolean;
}) => (compaction ? compactionLines(calls) : []);
