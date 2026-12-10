import { Effect } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { journalMcpCall } from "../mcp/mcp-call-journal.ts";
import type { McpToolServices } from "../mcp/mcp-tool-services.ts";
import { recordIdsOf, runCondition } from "./condition-check.ts";
import type {
  ConditionInput,
  ConditionResult,
  ConditionServices,
} from "./condition-check.ts";
import type { CheckFailureKind } from "./trigger-failure.ts";
import { runTriggerRead } from "./trigger-read.ts";
import type { TriggerRead } from "./trigger-read.ts";
import type { TriggerSources } from "./trigger-sources.ts";

export interface DryRunServices {
  readonly condition: ConditionServices;
  readonly mcp: McpToolServices;
  readonly behavior: Pick<BehaviorConfig, "scriptRunCostUsd">;
  readonly recordRunUsage: (
    eventId: string,
    costUsd: number
  ) => Effect.Effect<void>;
  readonly recordRunReads: (
    recordIds: readonly string[],
    eventId: string
  ) => Effect.Effect<void>;
}

export interface DryRun {
  readonly eventId: string;
  readonly script: string;
  readonly sources: TriggerSources;
  readonly read?: TriggerRead | undefined;
}

export type DryRunResult =
  | ConditionResult
  | { readonly _tag: "Unread"; readonly failureKind: CheckFailureKind };

const conditionInputOf = Effect.fnUntraced(function* conditionInputOf(
  { mcp }: DryRunServices,
  { eventId, sources, read }: DryRun
) {
  if (read === undefined) {
    return { _tag: "Records", sources } satisfies ConditionInput;
  }
  const outcome = yield* runTriggerRead(mcp, read);
  if (outcome.status !== undefined) {
    yield* journalMcpCall(mcp.journal, {
      _tag: "McpToolCalled",
      eventId,
      catalogId: read.connection,
      tool: read.tool,
      callClass: "Read",
      status: outcome.status,
    });
  }
  return outcome._tag === "Read"
    ? ({ _tag: "Service", readResult: outcome.result } satisfies ConditionInput)
    : ({ _tag: "Unread", failureKind: outcome.failureKind } as const);
});

export const dryRunOf = Effect.fnUntraced(function* dryRunOf(
  services: DryRunServices,
  dryRun: DryRun
) {
  const input = yield* conditionInputOf(services, dryRun);
  if (input._tag === "Unread") {
    return input satisfies DryRunResult;
  }
  yield* services.recordRunUsage(
    dryRun.eventId,
    services.behavior.scriptRunCostUsd
  );
  const result = yield* runCondition(services.condition, {
    script: dryRun.script,
    input,
  });
  if (result._tag === "Matched") {
    const recordIds = recordIdsOf(result.frozen);
    yield* services.recordRunReads(recordIds, dryRun.eventId);
    yield* services.condition.stores.files.recordTextReadsOfRecords(
      recordIds,
      dryRun.eventId
    );
  }
  return result satisfies DryRunResult;
});
