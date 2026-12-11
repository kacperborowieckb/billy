import { Effect, Option } from "effect";

import type { CodeCard } from "../approval/approval-summary.ts";
import { withVisibleCharacters } from "../approval/visible-characters.ts";
import { mcpEntryOf } from "../mcp/mcp-catalog.ts";
import type { McpCatalog } from "../mcp/mcp-catalog.ts";
import { pageDestinationOf } from "../page-read/page-read-names.ts";
import { pageHostOf } from "../page-read/page-url.ts";
import type { StoredScripts } from "../stored-script/stored-scripts.ts";
import type { ConditionServices } from "./condition-check.ts";
import {
  isPageWatchRead,
  isSignedInAsApproved,
  serviceReadOf,
} from "./trigger-read.ts";
import type { TriggerRead } from "./trigger-read.ts";
import {
  changeCardOf,
  lookCardOf,
  pageLookOf,
  pageReadLines,
  pageReadText,
  recordsReadText,
  resumeCardOf,
  serviceLookOf,
  serviceReadLines,
  serviceReadText,
  triggerCardOf,
} from "./trigger-text.ts";
import type {
  ShownAction,
  ShownWatch,
  WatchedService,
} from "./trigger-text.ts";
import { lookForWatchToolName, startWatchToolName } from "./trigger-values.ts";
import type { StoredTrigger } from "./triggers.ts";

export interface WatchCardServices {
  readonly condition: ConditionServices;
  readonly storedScripts: Pick<StoredScripts["Service"], "byVersion">;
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

export const watchedSourceNameOf = (catalog: McpCatalog, read: TriggerRead) =>
  isPageWatchRead(read)
    ? withVisibleCharacters(pageHostOf(read.url))
    : watchedServiceOf(catalog, read.connection).name;

export const sourceConnectionOfRead = (read: TriggerRead) =>
  isPageWatchRead(read)
    ? pageDestinationOf(pageHostOf(read.url))
    : read.connection;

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

type ShownRead = Pick<ShownWatch, "readText" | "readLines">;

const shownReadOf = Effect.fnUntraced(function* shownReadOf(
  services: WatchCardServices,
  trigger: StoredTrigger
) {
  const { read } = trigger;
  if (read !== undefined && isPageWatchRead(read)) {
    return {
      readText: pageReadText(read),
      readLines: pageReadLines(read),
    } satisfies ShownRead;
  }
  if (read !== undefined) {
    const service = watchedServiceOf(services.mcp.catalog, read.connection);
    return {
      readText: serviceReadText(read, service),
      readLines: serviceReadLines(read, service),
    } satisfies ShownRead;
  }
  const readText = recordsReadText(
    trigger,
    yield* trackerNamesOf(services, trigger)
  );
  return {
    readText,
    readLines: [
      `Billy reads: ${readText}.`,
      "It checks each time one of these changes.",
    ],
  } satisfies ShownRead;
});

const shownActionOf = Effect.fnUntraced(function* shownActionOf(
  { storedScripts }: WatchCardServices,
  { fireAction }: StoredTrigger
) {
  if (fireAction === undefined) {
    return;
  }
  const script = yield* storedScripts.byVersion(
    fireAction.storedScriptId,
    fireAction.storedScriptVersion
  );
  return Option.isSome(script)
    ? ({
        script: script.value.script,
        manifest: script.value.manifest,
        dryRunIntents: script.value.dryRunIntents,
      } satisfies ShownAction)
    : undefined;
});

const shownWatchOf = Effect.fnUntraced(function* shownWatchOf(
  services: WatchCardServices,
  trigger: StoredTrigger
) {
  return {
    trigger,
    ...(yield* shownReadOf(services, trigger)),
    action: yield* shownActionOf(services, trigger),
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
            connection: sourceConnectionOfRead(next.read),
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
    const read = serviceReadOf(watch.current.read);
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
      lookCardOf(
        watch.kind === "change" ? watch.current : next,
        isPageWatchRead(next.read)
          ? pageLookOf(next.read)
          : serviceLookOf(
              next.read,
              watchedServiceOf(services.mcp.catalog, next.read.connection)
            ),
        watch.kind === "change"
      ),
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
