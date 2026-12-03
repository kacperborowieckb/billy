import { compactionLines } from "./compaction-lines.ts";
import type { FakeModelCall } from "./fake-model-call.ts";
import { firstTurnCallOf, modelRequestLines } from "./model-request-lines.ts";

export const historyLines = ({
  calls,
  compaction,
  modelRequest,
  callsBeforeNewestGroup,
}: {
  readonly calls: readonly FakeModelCall[];
  readonly compaction: boolean;
  readonly modelRequest: boolean;
  readonly callsBeforeNewestGroup: number;
}) => [
  ...(compaction ? compactionLines(calls) : []),
  ...(modelRequest
    ? modelRequestLines(firstTurnCallOf(calls.slice(callsBeforeNewestGroup)))
    : []),
];
