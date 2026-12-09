import { Clock, DateTime, Effect, Option, Schema } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { WindowStatus } from "../cost-limit/cost-limit-status.ts";
import { markUntrustedFileText } from "../file/file-text.ts";
import type { AgentTool } from "../model-gateway/agent-tool.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import type { NestedCalls } from "../model-gateway/call-runner.ts";
import { markUntrustedContent } from "../notes/note.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { RecordedToolServices } from "../personal-agent/recorded-tool.ts";
import { localPeriodOf } from "../routine/routine-period.ts";
import type { NoData } from "./no-data.ts";
import { runScriptDescription, runScriptToolName } from "./script-api.ts";
import { ScriptFailed } from "./script-failure.ts";
import type { ScriptFailureKind } from "./script-failure.ts";
import { runIntents } from "./script-intents.ts";
import { refusalMissOf } from "./script-query-misses.ts";
import type { ScriptAnswers } from "./script-query-misses.ts";
import type {
  IntentTrace,
  ScriptRunLog,
  ScriptRunTrace,
} from "./script-run-trace.ts";
import type {
  ScriptLimits,
  ScriptOutcome,
  ScriptRunner,
} from "./script-runner.ts";
import { freezeSources, ScriptSourcesSchema } from "./script-sources.ts";
import type {
  FrozenSources,
  SnapshotStores,
  SourceDays,
} from "./script-sources.ts";

export { runScriptToolName };

export const maxScriptCharacters = 20_000;

const RunScriptInput = Schema.Struct({
  sources: ScriptSourcesSchema,
  script: Schema.String.pipe(
    Schema.check(Schema.isMinLength(1), Schema.isMaxLength(maxScriptCharacters))
  ),
});

type RunScriptCall = typeof RunScriptInput.Type;

export type ScriptLimitsConfig = Pick<
  BehaviorConfig,
  | "scriptCpuMillis"
  | "scriptReadCalls"
  | "scriptWallMillis"
  | "scriptResultMaxBytes"
  | "scriptSnapshotMaxRows"
  | "maxScriptRunsPerTurn"
  | "maxIntentsPerRun"
  | "scriptRunCostUsd"
>;

export interface RunScriptServices extends Omit<
  RecordedToolServices,
  "eventId"
> {
  readonly stores: SnapshotStores;
  readonly runner: ScriptRunner["Service"];
  readonly ownerTimeZone: Effect.Effect<Option.Option<DateTime.TimeZone.Named>>;
  readonly reachedCostLimit: Effect.Effect<Option.Option<WindowStatus>>;
  readonly recordRunUsage: (
    eventId: string,
    costUsd: number
  ) => Effect.Effect<void>;
  readonly recordRunReads: (
    recordIds: readonly string[],
    eventId: string
  ) => Effect.Effect<void>;
  readonly limits: ScriptLimitsConfig;
  readonly runLog: ScriptRunLog;
  readonly answers: ScriptAnswers;
}

export const scriptNotRunMessage =
  "The Script could not run. Tell the Owner that you could not compute it now.";

const failureAdvice: Readonly<Record<ScriptFailureKind, string>> = {
  network_blocked:
    "A Script has no network. Read only the api and run the Script again.",
  cpu_limit:
    "The Script used more CPU time than a Script may. Write a simpler Script and run it again.",
  subrequest_limit:
    "The Script made more read calls than a Script may. Read each Tracker once, compute in memory, and run it again.",
  timed_out:
    "The Script waited longer than a Script may. A Script must not wait; run it again without timers.",
  script_threw: "Fix the Script and run it again.",
  invalid_outcome:
    "The run must return either { values, intents? } with JSON values and Intents { tool, input }, or { noData: { kind, trackerIds } } with declared Tracker ids. Fix the Script and run it again.",
};

const failureMessageOf = ({ kind, message }: ScriptFailed) =>
  `The Script failed with ${kind}: ${message}. ${failureAdvice[kind]}`;

const scriptLimitsOf = (limits: ScriptLimitsConfig): ScriptLimits => ({
  cpuMs: limits.scriptCpuMillis,
  subRequests: limits.scriptReadCalls,
  wallMillis: limits.scriptWallMillis,
  resultMaxBytes: limits.scriptResultMaxBytes,
});

const refusedOutput = (reason: string) => ({
  refused: reason,
  next: "Tell the Owner the reason, and give no number of your own.",
});

const sourceDaysOf = Effect.fnUntraced(function* sourceDaysOf({
  ownerTimeZone,
}: RunScriptServices) {
  const timeZone = Option.getOrElse(
    yield* ownerTimeZone,
    (): DateTime.TimeZone => DateTime.zoneMakeOffset(0)
  );
  return {
    today: localPeriodOf(yield* DateTime.now, timeZone),
    timeZone,
  };
});

interface FrozenRun {
  readonly call: RunScriptCall;
  readonly toolCallId: string;
  readonly modelStepKey: number;
  readonly nestedCalls: NestedCalls | undefined;
  readonly eventId: string;
  readonly frozen: FrozenSources;
  readonly days: SourceDays;
}

interface RunResult {
  readonly outcome: ScriptOutcome | undefined;
  readonly failure: ScriptFailed | undefined;
  readonly limits: ScriptLimits;
  readonly runMillis: number;
}

const runTraceOf = (
  { call: { script, sources }, frozen }: FrozenRun,
  { outcome, failure, limits, runMillis }: RunResult,
  intents: readonly IntentTrace[]
): ScriptRunTrace => ({
  script,
  sources: {
    trackerIds: [...(sources.trackerIds ?? [])],
    drafts: sources.drafts ?? false,
    notes: sources.notes ?? false,
    fileExtracts: sources.fileExtracts ?? false,
    journal:
      sources.journal === undefined
        ? null
        : {
            from: sources.journal.from ?? null,
            to: sources.journal.to ?? null,
          },
  },
  rowIds: frozen.rowIds,
  rowCount: frozen.rowCount,
  snapshotHash: frozen.snapshotHash,
  outcome: outcome === undefined ? null : JSON.stringify(outcome),
  failureKind: failure?.kind ?? null,
  failureMessage: failure?.message ?? null,
  limits,
  trustLevel: frozen.trustLevel,
  runMillis,
  intents,
});

const markedForModel = (text: string, frozen: FrozenSources) =>
  frozen.readUntrustedFileText
    ? markUntrustedFileText(text)
    : markUntrustedContent(text);

const forModelOf = <A>(value: A, frozen: FrozenSources) =>
  frozen.trustLevel === "untrusted"
    ? markedForModel(JSON.stringify(value), frozen)
    : value;

const undeclaredTrackerIdsOf = (
  outcome: ScriptOutcome,
  frozen: FrozenSources
) =>
  "noData" in outcome
    ? outcome.noData.trackerIds.filter(
        (trackerId) => !frozen.rowIds.trackers.includes(trackerId)
      )
    : [];

const intentCountOf = (outcome: ScriptOutcome) =>
  "values" in outcome ? (outcome.intents?.length ?? 0) : 0;

const invalidOutcome = (message: string) =>
  Effect.fail(new ScriptFailed({ kind: "invalid_outcome", message }));

const declaredOutcomeOf =
  (frozen: FrozenSources, maxIntents: number) =>
  (outcome: ScriptOutcome): Effect.Effect<ScriptOutcome, ScriptFailed> => {
    const undeclared = undeclaredTrackerIdsOf(outcome, frozen);
    if (undeclared.length > 0) {
      return invalidOutcome(
        `noData names ${undeclared.join(", ")}, which the sources do not declare.`
      );
    }
    const intents = intentCountOf(outcome);
    return intents > maxIntents
      ? invalidOutcome(
          `The run returned ${intents} Intents, and one run may return at most ${maxIntents}.`
        )
      : Effect.succeed(outcome);
  };

const refusedRun = Effect.fnUntraced(function* refusedRun(
  services: RunScriptServices,
  frozen: FrozenSources,
  noData: NoData
) {
  yield* services.stores.routines.keepMiss(
    refusalMissOf(crypto.randomUUID(), noData)
  );
  return {
    trackerIds: frozen.rowIds.trackers,
    noData: forModelOf(noData, frozen),
    next: "There is no data for this question. Tell the Owner so, give no number, and run no other Script for this question.",
  };
});

const valuesNext = "Give these values as they are; compute no number yourself.";

const intentsNext =
  "Give these values as they are; compute no number yourself. Tell the Owner what each Intent did: one that waits for the Owner or was refused is not done.";

const answeredRun = Effect.fnUntraced(function* answeredRun(
  services: RunScriptServices,
  run: FrozenRun,
  { values, intents = [] }: Extract<ScriptOutcome, { readonly values: unknown }>
) {
  const { frozen, toolCallId } = run;
  yield* services.stores.routines.keepMiss(
    services.answers.answeredWith(frozen.rowIds.trackers)
  );
  const answer = {
    trackerIds: frozen.rowIds.trackers,
    values: forModelOf(values, frozen),
  };
  if (intents.length === 0) {
    return { output: { ...answer, next: valuesNext }, intents: [] };
  }
  if (frozen.trustLevel === "untrusted") {
    run.nestedCalls?.readResult({
      toolCallId,
      toolName: runScriptToolName,
      input: run.call,
      output: answer,
    });
  }
  const ran = yield* runIntents(
    { ...services, eventId: run.eventId },
    {
      scriptCallId: toolCallId,
      modelStepKey: run.modelStepKey,
      nestedCalls: run.nestedCalls,
    },
    intents
  );
  return {
    output: {
      ...answer,
      intents: forModelOf(
        ran.map(({ result }) => result),
        frozen
      ),
      next: intentsNext,
    },
    intents: ran.map(({ trace }) => trace),
  };
});

const recordIdsOf = ({ rowIds }: FrozenSources) => [
  ...rowIds.trackers,
  ...rowIds.entries,
  ...rowIds.notes,
  ...rowIds.files,
];

const recordRunReads = Effect.fnUntraced(function* recordRunReads(
  services: RunScriptServices,
  { frozen, eventId }: FrozenRun
) {
  const recordIds = recordIdsOf(frozen);
  yield* services.recordRunReads(recordIds, eventId);
  yield* services.stores.files
    .recordTextReadsOfRecords(recordIds, eventId)
    .pipe(Effect.orDie);
});

const runFrozen = Effect.fnUntraced(function* runFrozen(
  services: RunScriptServices,
  run: FrozenRun
) {
  const { call, toolCallId, eventId, frozen, days } = run;
  const limits = scriptLimitsOf(services.limits);
  yield* recordRunReads(services, run);
  yield* services.recordRunUsage(eventId, services.limits.scriptRunCostUsd);
  const startedAt = yield* Clock.currentTimeMillis;
  const ran = yield* services.runner
    .run({
      script: call.script,
      snapshot: {
        today: days.today,
        timeZone: DateTime.zoneToString(days.timeZone),
        rows: frozen.rows,
      },
      limits,
    })
    .pipe(
      Effect.flatMap(
        declaredOutcomeOf(frozen, services.limits.maxIntentsPerRun)
      ),
      Effect.result
    );
  const runMillis = (yield* Clock.currentTimeMillis) - startedAt;
  const outcome = ran._tag === "Success" ? ran.success : undefined;
  const failure = ran._tag === "Failure" ? ran.failure : undefined;
  const recordRun = (intents: readonly IntentTrace[]) =>
    services.runLog.record(
      toolCallId,
      runTraceOf(run, { outcome, failure, limits, runMillis }, intents)
    );
  if (ran._tag === "Failure") {
    recordRun([]);
    if (frozen.trustLevel === "untrusted") {
      return {
        trackerIds: frozen.rowIds.trackers,
        failed: markedForModel(failureMessageOf(ran.failure), frozen),
      };
    }
    return yield* new ToolFailed({ message: failureMessageOf(ran.failure) });
  }
  if ("noData" in ran.success) {
    recordRun([]);
    return yield* refusedRun(services, frozen, ran.success.noData);
  }
  const answered = yield* answeredRun(services, run, ran.success);
  recordRun(answered.intents);
  return answered.output;
});

const runScript = (services: RunScriptServices, eventId: string) =>
  Effect.fnUntraced(function* runScriptEffect(
    call: RunScriptCall,
    {
      toolCallId,
      modelStepKey,
      nestedCalls,
    }: {
      readonly toolCallId: string;
      readonly modelStepKey: number;
      readonly nestedCalls?: NestedCalls | undefined;
    }
  ) {
    if (services.runLog.runCount() >= services.limits.maxScriptRunsPerTurn) {
      return refusedOutput(
        `This reply already ran ${services.limits.maxScriptRunsPerTurn} Scripts, the most for one reply.`
      );
    }
    const reached = yield* services.reachedCostLimit;
    if (Option.isSome(reached)) {
      return refusedOutput(
        `The ${reached.value.window} Owner Cost Limit is reached, so the Script did not run. It resets at ${reached.value.resetsAtText}.`
      );
    }
    const days = yield* sourceDaysOf(services);
    const read = yield* freezeSources(services.stores, {
      sources: call.sources,
      days,
      maxRows: services.limits.scriptSnapshotMaxRows,
    });
    switch (read._tag) {
      case "UnknownTrackers": {
        return yield* new ToolFailed({
          message: `No Tracker has the id ${read.trackerIds.join(", ")}. Use the Tracker ids of the Owner Context Block and run the Script again.`,
        });
      }
      case "TooManyRows": {
        return refusedOutput(
          `The sources hold ${read.rows} rows, and a Script may read at most ${read.limit}. Declare fewer sources, or a shorter journal range.`
        );
      }
      case "Frozen": {
        return yield* runFrozen(services, {
          call,
          toolCallId,
          modelStepKey,
          nestedCalls,
          eventId,
          frozen: read.frozen,
          days,
        });
      }
      default: {
        return read satisfies never;
      }
    }
  });

export const runScriptTool = (
  services: RunScriptServices,
  eventId: string
): AgentTool => ({
  ...recordedTool(
    { eventId, progress: services.progress, redactor: services.redactor },
    {
      name: runScriptToolName,
      callClass: "Read",
      description: runScriptDescription,
      inputSchema: RunScriptInput,
      failureMessage: scriptNotRunMessage,
      runsOutsideTransaction: true,
      work: runScript(services, eventId),
    }
  ),
  scriptRunOf: services.runLog.runOf,
});
