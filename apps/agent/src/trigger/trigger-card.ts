import { Effect } from "effect";

import type { CodeCard } from "../approval/approval-summary.ts";
import { mcpEntryOf } from "../mcp/mcp-catalog.ts";
import type { McpCatalog } from "../mcp/mcp-catalog.ts";
import type { ConditionServices } from "./condition-check.ts";
import { isSignedInAsApproved } from "./trigger-read.ts";
import {
  changeCardOf,
  lookCardOf,
  recordsReadText,
  resumeCardOf,
  serviceReadLines,
  serviceReadText,
  triggerCardOf,
} from "./trigger-text.ts";
import type { ShownWatch, WatchedService } from "./trigger-text.ts";
import { lookForWatchToolName, startWatchToolName } from "./trigger-values.ts";
import type { StoredTrigger } from "./triggers.ts";

export interface WatchCardServices {
  readonly condition: ConditionServices;
  readonly mcp: {
    readonly catalog: McpCatalog;
    readonly signIns: ReadonlyMap<string, string>;
  };
}

export type CardedWatch =
  | { readonly kind: "set_up"; readonly next: StoredTrigger }
  | {
      readonly kind: "change";
      readonly current: StoredTrigger;
      readonly next: StoredTrigger;
    }
  | {
      readonly kind: "resume";
      readonly current: StoredTrigger;
      readonly hasEnded: boolean;
    };

export const watchedServiceOf = (
  catalog: McpCatalog,
  connection: string
): WatchedService => {
  const entry = mcpEntryOf(catalog, connection);
  return {
    name: entry?.displayName ?? connection,
    pollSeconds: entry?.pollSeconds ?? 0,
  };
};

const trackerNamesOf = Effect.fnUntraced(function* trackerNamesOf(
  { condition }: WatchCardServices,
  { sources }: StoredTrigger
) {
  const routines = yield* condition.stores.routines.list;
  const names = new Map(
    routines.flatMap(({ trackers }) =>
      trackers.map(({ trackerId, name }) => [trackerId, name] as const)
    )
  );
  return (sources.trackerIds ?? []).map((id) => names.get(id) ?? id);
});

const shownWatchOf = Effect.fnUntraced(function* shownWatchOf(
  services: WatchCardServices,
  trigger: StoredTrigger
) {
  const { read } = trigger;
  if (read !== undefined) {
    const service = watchedServiceOf(services.mcp.catalog, read.connection);
    return {
      trigger,
      readText: serviceReadText(read, service),
      readLines: serviceReadLines(read, service),
    } satisfies ShownWatch;
  }
  const readText = recordsReadText(
    trigger,
    yield* trackerNamesOf(services, trigger)
  );
  return {
    trigger,
    readText,
    readLines: [
      `Billy reads: ${readText}.`,
      "It checks each time one of these changes.",
    ],
  } satisfies ShownWatch;
});

const startedByCodeTool = (
  card: CodeCard,
  next: StoredTrigger,
  replaces: number
): CodeCard =>
  next.read === undefined
    ? card
    : {
        ...card,
        runs: {
          toolName: next.awaitsLook ? lookForWatchToolName : startWatchToolName,
          input: {
            triggerId: next.triggerId,
            connection: next.read.connection,
            version: next.version,
            replaces,
          },
        },
      };

export const watchCardOf = Effect.fnUntraced(function* watchCardOf(
  services: WatchCardServices,
  watch: CardedWatch
) {
  const timeZone = yield* services.condition.timeZone;
  if (watch.kind === "resume") {
    const { read } = watch.current;
    return resumeCardOf(
      yield* shownWatchOf(services, watch.current),
      timeZone,
      {
        hasEnded: watch.hasEnded,
        isNewSignIn:
          read !== undefined && !isSignedInAsApproved(services.mcp, read),
      }
    );
  }
  const { next } = watch;
  const replaces =
    watch.kind === "change" ? watch.current.version : next.version;
  if (next.awaitsLook && next.read !== undefined) {
    return startedByCodeTool(
      lookCardOf(watch.kind === "change" ? watch.current : next, next.read, {
        service: watchedServiceOf(services.mcp.catalog, next.read.connection),
        isChange: watch.kind === "change",
      }),
      next,
      replaces
    );
  }
  const shown = yield* shownWatchOf(services, next);
  return startedByCodeTool(
    watch.kind === "change"
      ? changeCardOf(
          yield* shownWatchOf(services, watch.current),
          shown,
          timeZone
        )
      : triggerCardOf(shown, timeZone),
    next,
    replaces
  );
});
