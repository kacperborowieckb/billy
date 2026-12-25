import { DateTime, Effect, Option } from "effect";
import type { Schema } from "effect";

import { declaredOutcomeOf } from "../code-mode/declared-outcome.ts";
import { HandedOutRecords } from "../code-mode/handed-out-records.ts";
import { scriptLimitsOf, sourceDaysOf } from "../code-mode/run-script-tool.ts";
import type { ScriptLimitsConfig } from "../code-mode/run-script-tool.ts";
import { failureMessageOf } from "../code-mode/script-failure.ts";
import type {
  ScriptRunner,
  ServiceReadResult,
} from "../code-mode/script-runner.ts";
import { freezeSources, noFrozenSources } from "../code-mode/script-sources.ts";
import type {
  FrozenSources,
  SnapshotStores,
  SourceDays,
} from "../code-mode/script-sources.ts";
import type { RunTaint } from "../code-mode/script-taint.ts";
import type { WindowStatus } from "../cost-limit/cost-limit-status.ts";
import type { FrozenRead } from "../mcp/frozen-read.ts";
import { trustLevelOfParts } from "../notes/note.ts";
import type { PickedEntry } from "../routine/metric-aggregates.ts";
import { routineTodayOf } from "../routine/routine-today.ts";
import type { StoredRoutine } from "../routine/routines.ts";
import { withMoreInEachGroup } from "./groups-with-more.ts";
import type { MoreValues } from "./groups-with-more.ts";
import { metricOnDay, pickedEntryOf, queryOfMore } from "./page-query.ts";
import type { PageQuery } from "./page-query.ts";
import type {
  FrozenQuery,
  FrozenScript,
  FrozenServiceSource,
  LiveSource,
} from "./page-source.ts";
import { argumentsOnDay } from "./relative-dates.ts";

export interface ServiceReadRequest {
  readonly read: FrozenRead;
  readonly source: string;
  readonly eventId: string;
}

export type ServiceAnswer =
  | { readonly _tag: "Read"; readonly result: ServiceReadResult }
  | {
      readonly _tag: "Unread";
      readonly problem: string;
      readonly detail: string;
    };

export type ReadService = (
  request: ServiceReadRequest
) => Effect.Effect<ServiceAnswer>;

export interface RecordSourceServices {
  readonly stores: SnapshotStores;
  readonly runner: ScriptRunner["Service"];
  readonly ownerTimeZone: Effect.Effect<Option.Option<DateTime.TimeZone.Named>>;
  readonly reachedCostLimit: Effect.Effect<Option.Option<WindowStatus>>;
  readonly recordRunUsage: (
    eventId: string,
    costUsd: number
  ) => Effect.Effect<void>;
  readonly limits: Pick<
    ScriptLimitsConfig,
    | "scriptCpuMillis"
    | "scriptReadCalls"
    | "scriptWallMillis"
    | "scriptResultMaxBytes"
    | "scriptSnapshotMaxRows"
    | "scriptRunCostUsd"
  >;
}

export interface PageSourceServices extends RecordSourceServices {
  readonly readService: ReadService;
}

interface RecordsRead extends RunTaint {
  readonly recordIds: readonly string[];
}

export interface ReadSource extends RecordsRead {
  readonly _tag: "Read";
  readonly data: Schema.Json;
  readonly readAt: string;
}

export interface SourceNotRead extends RecordsRead {
  readonly _tag: "NotRead";
  readonly problem: string;
  readonly detail: string;
}

export type SourceRead = ReadSource | SourceNotRead;

type SourceAnswer = Omit<ReadSource, "readAt"> | SourceNotRead;

const nothingRead: RecordsRead = {
  trustLevel: "owner",
  readUntrustedFileText: false,
  recordIds: [],
};

const recordGoneProblem = "The record that this value comes from is gone.";

const notComputedProblem = "I could not compute this value.";

const tooManyRecordsProblem = "There are too many records for this value.";

const noDataProblem = "There is no data for this value.";

const notRead = (
  problem: string,
  detail: string,
  read: RecordsRead = nothingRead
): SourceNotRead => ({ _tag: "NotRead", problem, detail, ...read });

export const costLimitProblemOf = ({ window, resetsAtText }: WindowStatus) =>
  `The ${window} cost limit is reached, so this is the last value. I read it again after ${resetsAtText}.`;

const routinesOfQuery = Effect.fnUntraced(function* routinesOfQuery(
  { stores: { routines } }: PageSourceServices,
  { routineId, query: { groupBy } }: FrozenQuery
) {
  const found = yield* Effect.forEach(
    [
      routineId,
      ...(groupBy !== undefined && "routineDays" in groupBy
        ? [groupBy.routineDays]
        : []),
    ],
    routines.byId
  );
  return found.flatMap(Option.toArray);
});

const recordsOfQuery = Effect.fnUntraced(function* recordsOfQuery(
  { stores: { routines } }: PageSourceServices,
  found: readonly StoredRoutine[],
  { drafts }: Pick<PageQuery, "drafts">
) {
  const trackerIds = found.flatMap(({ trackers }) =>
    trackers.map(({ trackerId }) => trackerId)
  );
  const entries = yield* routines.entryRowsOf(trackerIds, drafts ?? false);
  return {
    trustLevel: trustLevelOfParts([...found, ...entries]),
    readUntrustedFileText: false,
    recordIds: [
      ...found.map(({ routineId }) => routineId),
      ...trackerIds,
      ...entries.map(({ entryId }) => entryId),
    ],
  } satisfies RecordsRead;
});

const resultOfQuery = Effect.fnUntraced(function* resultOfQuery(
  { ownerTimeZone, stores: { routines } }: PageSourceServices,
  { routineId, query }: FrozenQuery
) {
  const today = yield* routineTodayOf(ownerTimeZone);
  const resultOf = (one: PageQuery, ofEntry?: PickedEntry) =>
    routines.answerMetric({
      routineId,
      metric: metricOnDay(one, today),
      today,
      ofEntry,
    });
  const first = yield* resultOf(query);
  const { also = [], groupBy } = query;
  if (
    also.length === 0 ||
    groupBy === undefined ||
    first._tag === "RoutineGone" ||
    first.outcome._tag !== "Answered"
  ) {
    return first;
  }
  const more: MoreValues[] = [];
  for (const one of also) {
    const result = yield* resultOf(
      queryOfMore(query, one),
      pickedEntryOf(query, one)
    );
    if (result._tag === "RoutineGone" || result.outcome._tag !== "Answered") {
      return result;
    }
    more.push({ key: one.key, answer: result.outcome.answer });
  }
  return {
    _tag: "Ran" as const,
    outcome: {
      _tag: "Answered" as const,
      answer: withMoreInEachGroup(first.outcome.answer, groupBy, more),
    },
  };
});

const answerOfQuery = Effect.fnUntraced(function* answerOfQuery(
  services: PageSourceServices,
  source: FrozenQuery
) {
  const result = yield* resultOfQuery(services, source);
  if (result._tag === "RoutineGone") {
    return notRead(
      recordGoneProblem,
      `no Routine has the id ${source.routineId}`
    );
  }
  const { outcome } = result;
  switch (outcome._tag) {
    case "Answered": {
      const read = yield* recordsOfQuery(
        services,
        yield* routinesOfQuery(services, source),
        source.query
      );
      return {
        _tag: "Read",
        data: outcome.answer,
        ...read,
      } satisfies SourceAnswer;
    }
    case "Invalid": {
      return notRead(notComputedProblem, outcome.problems.join("; "));
    }
    case "OverLimit": {
      return notRead(tooManyRecordsProblem, outcome.reason);
    }
    case "Unsupported": {
      return notRead(notComputedProblem, outcome.reason);
    }
    default: {
      return outcome satisfies never;
    }
  }
});

interface ScriptInput {
  readonly frozen: FrozenSources;
  readonly days: SourceDays;
  readonly readResult?: ServiceReadResult;
}

const runDeclaredScript = Effect.fnUntraced(function* runDeclaredScript(
  services: PageSourceServices,
  { script }: Pick<FrozenScript, "script">,
  { frozen, days: { today, timeZone }, readResult }: ScriptInput
) {
  const handedOut = new HandedOutRecords();
  const ran = yield* services.runner
    .run({
      handedOut,
      script,
      snapshot: {
        today,
        timeZone: DateTime.zoneToString(timeZone),
        rows: frozen.rows,
        ...(readResult === undefined ? {} : { readResult }),
      },
      limits: scriptLimitsOf(services.limits, services.limits.scriptWallMillis),
    })
    .pipe(Effect.flatMap(declaredOutcomeOf(frozen, 0)), Effect.result);
  const read: RecordsRead = {
    trustLevel: frozen.trustLevel,
    readUntrustedFileText: frozen.readUntrustedFileText,
    recordIds: [...new Set([...frozen.rowIds.trackers, ...handedOut.ids()])],
  };
  if (ran._tag === "Failure") {
    return notRead(notComputedProblem, failureMessageOf(ran.failure), read);
  }
  if ("noData" in ran.success) {
    return notRead(
      noDataProblem,
      `the Script answered noData with the kind ${ran.success.noData.kind}`,
      read
    );
  }
  return {
    _tag: "Read",
    data: ran.success.values,
    ...read,
  } satisfies SourceAnswer;
});

const answerOfScript = Effect.fnUntraced(function* answerOfScript(
  services: PageSourceServices,
  source: FrozenScript,
  eventId: string
) {
  const days = yield* sourceDaysOf(services);
  const read = yield* freezeSources(services.stores, {
    sources: source.sources,
    days,
    maxRows: services.limits.scriptSnapshotMaxRows,
  });
  switch (read._tag) {
    case "UnknownTrackers": {
      return notRead(
        recordGoneProblem,
        `no Tracker has the id ${read.trackerIds.join(", ")}`
      );
    }
    case "TooManyRows": {
      return notRead(
        tooManyRecordsProblem,
        `the sources hold ${read.rows} rows, and a Script may read at most ${read.limit}`
      );
    }
    case "Frozen": {
      yield* services.recordRunUsage(eventId, services.limits.scriptRunCostUsd);
      return yield* runDeclaredScript(services, source, {
        days,
        frozen: read.frozen,
      });
    }
    default: {
      return read satisfies never;
    }
  }
});

const answerOfService = Effect.fnUntraced(function* answerOfService(
  services: PageSourceServices,
  { name, read, script }: FrozenServiceSource,
  eventId: string
) {
  const days = yield* sourceDaysOf(services);
  const answer = yield* services.readService({
    read: { ...read, arguments: argumentsOnDay(read.arguments, days) },
    source: name,
    eventId,
  });
  if (answer._tag === "Unread") {
    return notRead(answer.problem, answer.detail);
  }
  yield* services.recordRunUsage(eventId, services.limits.scriptRunCostUsd);
  return yield* runDeclaredScript(
    services,
    { script },
    {
      days,
      frozen: { ...noFrozenSources, trustLevel: "untrusted" },
      readResult: answer.result,
    }
  );
});

const answerOf = (
  services: PageSourceServices,
  source: LiveSource,
  eventId: string
) => {
  switch (source.kind) {
    case "query": {
      return answerOfQuery(services, source);
    }
    case "script": {
      return answerOfScript(services, source, eventId);
    }
    case "service": {
      return answerOfService(services, source, eventId);
    }
    default: {
      return source satisfies never;
    }
  }
};

export const readPageSource = Effect.fnUntraced(function* readPageSource(
  services: PageSourceServices,
  source: LiveSource,
  eventId: string
) {
  const reached = yield* services.reachedCostLimit;
  if (Option.isSome(reached)) {
    const problem = costLimitProblemOf(reached.value);
    return notRead(problem, problem) satisfies SourceRead;
  }
  const readAt = DateTime.formatIso(yield* DateTime.now);
  const answer = yield* answerOf(services, source, eventId);
  return answer._tag === "Read"
    ? ({ ...answer, readAt } satisfies SourceRead)
    : answer;
});
