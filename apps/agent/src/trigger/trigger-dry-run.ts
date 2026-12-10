import { Effect } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { journalMcpCall } from "../mcp/mcp-call-journal.ts";
import type { McpToolServices } from "../mcp/mcp-tool-services.ts";
import type { RecordToolCost } from "../model-gateway/usage-ledger.ts";
import {
  browserCostUsdOf,
  browserMillisOf,
  journalPageRead,
} from "../page-read/page-read-outcome.ts";
import type { PageReader } from "../page-read/page-reader.ts";
import { recordIdsOf, runCondition } from "./condition-check.ts";
import type {
  ConditionInput,
  ConditionResult,
  ConditionServices,
} from "./condition-check.ts";
import { pageUnreadTextOf, readWatchedPage } from "./page-watch-read.ts";
import type { CheckFailureKind } from "./trigger-failure.ts";
import { isPageWatchRead, runTriggerRead } from "./trigger-read.ts";
import type { PageWatchRead, TriggerRead } from "./trigger-read.ts";
import type { TriggerSources } from "./trigger-sources.ts";

export interface DryRunServices {
  readonly condition: ConditionServices;
  readonly mcp: McpToolServices;
  readonly pageReader: PageReader["Service"];
  readonly recordToolCost: RecordToolCost;
  readonly behavior: Pick<
    BehaviorConfig,
    | "scriptRunCostUsd"
    | "pageReadTimeoutMillis"
    | "pageNavigationTimeoutMillis"
    | "browserRunHourCostUsd"
  >;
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
  | {
      readonly _tag: "Unread";
      readonly failureKind: CheckFailureKind;
      readonly detail?: string;
    };

const pageInputOf = Effect.fnUntraced(function* pageInputOf(
  { pageReader, recordToolCost, mcp, behavior }: DryRunServices,
  eventId: string,
  read: PageWatchRead
) {
  const outcome = yield* readWatchedPage(pageReader, behavior, read);
  if (browserMillisOf(outcome.page) !== undefined) {
    yield* recordToolCost({
      task: "page_read",
      eventId,
      costUsd: browserCostUsdOf(outcome.page, behavior),
    });
  }
  yield* journalPageRead(mcp.journal, { eventId, url: read.url }, outcome.page);
  return outcome._tag === "Read"
    ? ({ _tag: "Service", readResult: outcome.result } satisfies ConditionInput)
    : ({
        _tag: "Unread",
        failureKind: outcome.failureKind,
        detail: pageUnreadTextOf(outcome.page),
      } as const);
});

const conditionInputOf = Effect.fnUntraced(function* conditionInputOf(
  services: DryRunServices,
  { eventId, sources, read }: DryRun
) {
  if (read === undefined) {
    return { _tag: "Records", sources } satisfies ConditionInput;
  }
  if (isPageWatchRead(read)) {
    return yield* pageInputOf(services, eventId, read);
  }
  const { mcp } = services;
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

export const dryRunFailureOf = (
  result: Exclude<DryRunResult, { readonly _tag: "Matched" }>
) => {
  switch (result._tag) {
    case "Unread": {
      return result.detail ?? `The read did not work (${result.failureKind}).`;
    }
    case "UnknownTrackers": {
      return `No Tracker has the id ${result.trackerIds.join(", ")}. Use the Tracker ids of the Owner Context Block.`;
    }
    case "TooManyRows": {
      return `The sources hold ${result.rows} rows, and a check may read at most ${result.limit}. Declare fewer sources.`;
    }
    case "Failed": {
      const { kind, message } = result.failure;
      return result.frozen.trustLevel === "owner"
        ? `The check failed with ${kind}: ${message}`
        : `The check failed with ${kind}.`;
    }
    default: {
      return result satisfies never;
    }
  }
};
