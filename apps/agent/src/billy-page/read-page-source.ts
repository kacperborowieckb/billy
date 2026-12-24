import { DateTime, Effect, Option } from "effect";
import type { Schema } from "effect";

import { declaredOutcomeOf } from "../code-mode/declared-outcome.ts";
import { HandedOutRecords } from "../code-mode/handed-out-records.ts";
import { scriptLimitsOf, sourceDaysOf } from "../code-mode/run-script-tool.ts";
import type { ScriptLimitsConfig } from "../code-mode/run-script-tool.ts";
import { failureMessageOf } from "../code-mode/script-failure.ts";
import type { ScriptRunner } from "../code-mode/script-runner.ts";
import { freezeSources } from "../code-mode/script-sources.ts";
import type {
  FrozenSources,
  SnapshotStores,
} from "../code-mode/script-sources.ts";
import type { RunTaint } from "../code-mode/script-taint.ts";
import type { WindowStatus } from "../cost-limit/cost-limit-status.ts";
import { trustLevelOfParts } from "../notes/note.ts";
import type { Metric } from "../routine/metric.ts";
import { routineTodayOf } from "../routine/routine-today.ts";
import type { StoredRoutine } from "../routine/routines.ts";
import type {
  DeclaredQuery,
  DeclaredScript,
  DeclaredSource,
} from "./page-source.ts";

export interface PageSourceServices {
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

const costLimitProblemOf = ({ window, resetsAtText }: WindowStatus) =>
  `The ${window} cost limit is reached, so this is the last value. I read it again after ${resetsAtText}.`;

const routinesOfQuery = Effect.fnUntraced(function* routinesOfQuery(
  { stores: { routines } }: PageSourceServices,
  { routineId, query: { groupBy } }: DeclaredQuery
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
  { drafts }: Metric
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

const answerOfQuery = Effect.fnUntraced(function* answerOfQuery(
  services: PageSourceServices,
  source: DeclaredQuery
) {
  const result = yield* services.stores.routines.answerMetric({
    routineId: source.routineId,
    metric: source.query,
    today: yield* routineTodayOf(services.ownerTimeZone),
  });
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

const runDeclaredScript = Effect.fnUntraced(function* runDeclaredScript(
  services: PageSourceServices,
  { script }: DeclaredScript,
  { frozen, today, timeZone }: ScriptDay & { readonly frozen: FrozenSources }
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

interface ScriptDay {
  readonly today: string;
  readonly timeZone: DateTime.TimeZone;
}

const answerOfScript = Effect.fnUntraced(function* answerOfScript(
  services: PageSourceServices,
  source: DeclaredScript,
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
        ...days,
        frozen: read.frozen,
      });
    }
    default: {
      return read satisfies never;
    }
  }
});

const answerOf = (
  services: PageSourceServices,
  source: DeclaredSource,
  eventId: string
) => {
  switch (source.kind) {
    case "query": {
      return answerOfQuery(services, source);
    }
    case "script": {
      return answerOfScript(services, source, eventId);
    }
    default: {
      return source satisfies never;
    }
  }
};

export const readPageSource = Effect.fnUntraced(function* readPageSource(
  services: PageSourceServices,
  source: DeclaredSource,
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
