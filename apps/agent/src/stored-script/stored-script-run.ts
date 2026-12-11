import { Effect, Option } from "effect";

import type { DraftApproval } from "../approval/pending-approvals.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { Intent } from "../code-mode/script-runner.ts";
import type { FrozenSources } from "../code-mode/script-sources.ts";
import { Files } from "../file/files.ts";
import { journalMcpCall } from "../mcp/mcp-call-journal.ts";
import { mcpCatalogToolOf, mcpEntryOf } from "../mcp/mcp-catalog.ts";
import { rememberResultIds } from "../mcp/mcp-read-id-memory.ts";
import { resultIdsOutput } from "../mcp/mcp-result-ids.ts";
import type { McpToolServices } from "../mcp/mcp-tool-services.ts";
import type { TrustLevel } from "../notes/note.ts";
import type { OwnerId } from "../owner-id.ts";
import { fail } from "../personal-agent/delivery.ts";
import { holdProactiveMessage } from "../personal-agent/fired-hold.ts";
import { Inbox } from "../personal-agent/inbox.ts";
import type { ScheduleFiredEvent } from "../personal-agent/inbox.ts";
import { reachedCostLimit } from "../personal-agent/owner-cost-limit-gate.ts";
import { replied } from "../personal-agent/stored-turn.ts";
import { targetLabelsOfSteps } from "../personal-agent/target-labels.ts";
import { deliverTurnOutcome } from "../personal-agent/turn-delivery.ts";
import { sendFailureOf } from "../personal-agent/turn-failure.ts";
import { TurnProgress } from "../personal-agent/turn-progress.ts";
import type { SideSession } from "../personal-agent/turn-session.ts";
import { quietHoursEnd } from "../proactive/proactive-gate.ts";
import { everyChange, receiptOf, undoableCallsOf } from "../receipt/receipt.ts";
import type { RunStoredScript } from "../schedule/schedule-action.ts";
import { Redactor } from "../tracing/redactor.ts";
import { TurnTraces } from "../tracing/turn-trace.ts";
import {
  recordIdsOf,
  runStoredScriptOver,
} from "../trigger/condition-check.ts";
import type { ConditionInput } from "../trigger/condition-check.ts";
import { conditionServicesOf } from "../trigger/trigger-checks.ts";
import { runTriggerRead, serviceReadOf } from "../trigger/trigger-read.ts";
import type { ServiceRead } from "../trigger/trigger-read.ts";
import { firstIntentOutside } from "./script-manifest.ts";
import type { ScriptManifest } from "./script-manifest.ts";
import {
  boundContextOf,
  failureOfIntents,
  runServicesOf,
  runStoredIntents,
} from "./stored-script-intents.ts";
import {
  costLimitSkipText,
  ranText,
  runFailedText,
} from "./stored-script-text.ts";
import type { StoredScriptRunFailure } from "./stored-script-text.ts";
import { StoredScripts } from "./stored-scripts.ts";
import type { StoredScript } from "./stored-scripts.ts";

interface StoredScriptRun {
  readonly ownerId: OwnerId;
  readonly behavior: BehaviorConfig;
  readonly event: ScheduleFiredEvent;
  readonly session: SideSession;
  readonly script: StoredScript;
}

export const storedScriptIdPrefix = "stored-script";

const goalInputOf = ({ goal }: Pick<StoredScript, "goal">) => ({
  role: "user" as const,
  content: goal,
});

interface DeliveredRun {
  readonly run: StoredScriptRun;
  readonly text: string;
  readonly drafts: readonly DraftApproval[];
  readonly trustLevel: TrustLevel;
}

const deliver = Effect.fnUntraced(function* deliver({
  run: { event, session, script },
  text,
  drafts,
  trustLevel,
}: DeliveredRun) {
  const progress = yield* TurnProgress;
  const delivery = yield* deliverTurnOutcome({
    event,
    text,
    drafts,
    reaction: undefined,
    replyTo: event,
  });
  if (delivery._tag === "Failed") {
    yield* fail(event, "scheduled_task", sendFailureOf(delivery));
    return;
  }
  yield* session.commit({
    eventId: event.eventId,
    inputs: [goalInputOf(script)],
    steps: yield* progress.completedFor(event.eventId),
    ending: replied(text),
    trustLevel,
  });
  yield* (yield* Inbox).markDone([event]);
});

interface TracedRun {
  readonly script: StoredScript;
  readonly eventId: string;
  readonly frozen: FrozenSources | undefined;
  readonly intents: readonly {
    readonly callId: string;
    readonly tool: string;
    readonly outcome: string;
    readonly pendingApprovalId: string | null;
  }[];
  readonly failure: StoredScriptRunFailure | undefined;
}

const recordRunTrace = Effect.fnUntraced(function* recordRunTrace({
  script,
  eventId,
  frozen,
  intents,
  failure,
}: TracedRun) {
  const redactor = yield* Redactor;
  const read = serviceReadOf(script.read);
  yield* (yield* TurnTraces).record({
    eventId,
    task: "stored_script_run",
    result:
      failure === undefined ? "stored_script_ran" : "stored_script_failed",
    storedScriptId: script.storedScriptId,
    version: script.version,
    script: redactor.redact(script.script),
    ...(read === undefined ? {} : { read: `${read.connection} ${read.tool}` }),
    rowIds: frozen === undefined ? [] : recordIdsOf(frozen),
    inputHash: frozen?.snapshotHash ?? null,
    intents,
    failureKind: failure ?? null,
  });
});

const endWith = Effect.fnUntraced(function* endWith(
  run: StoredScriptRun,
  outcome: {
    readonly failure: StoredScriptRunFailure | undefined;
    readonly frozen: FrozenSources | undefined;
    readonly intents?: TracedRun["intents"];
  }
) {
  const scripts = yield* StoredScripts;
  yield* scripts.endRun(run.event.eventId, {
    state: outcome.failure === undefined ? "done" : "failed",
    failureKind: outcome.failure ?? null,
    recordIds: outcome.frozen === undefined ? [] : recordIdsOf(outcome.frozen),
  });
  yield* recordRunTrace({
    script: run.script,
    eventId: run.event.eventId,
    frozen: outcome.frozen,
    intents: outcome.intents ?? [],
    failure: outcome.failure,
  });
});

const failedRun = Effect.fnUntraced(function* failedRun(
  run: StoredScriptRun,
  failure: StoredScriptRunFailure,
  frozen: FrozenSources | undefined
) {
  yield* endWith(run, { failure, frozen });
  yield* deliver({
    run,
    text: runFailedText(run.script.label, failure),
    drafts: [],
    trustLevel: frozen?.trustLevel ?? run.script.trustLevel,
  });
});

const keepReadIds = (mcp: McpToolServices, read: ServiceRead, text: string) => {
  const entry = mcpEntryOf(mcp.catalog, read.connection);
  const declared =
    entry === undefined ? undefined : mcpCatalogToolOf(entry, read.tool);
  return rememberResultIds(
    mcp,
    { connection: read.connection, tool: read.tool, arguments: read.arguments },
    {
      connection: read.connection,
      tool: read.tool,
      status: "done",
      ...resultIdsOutput(declared?.resultIds, text),
    }
  );
};

type InputOutcome =
  | { readonly _tag: "Input"; readonly input: ConditionInput }
  | { readonly _tag: "Unread" };

const conditionInputOf = Effect.fnUntraced(function* conditionInputOf(
  mcp: McpToolServices,
  { script, event }: StoredScriptRun
) {
  const read = serviceReadOf(script.read);
  if (read === undefined) {
    return {
      _tag: "Input",
      input: { _tag: "Records", sources: script.sources },
    } satisfies InputOutcome;
  }
  const outcome = yield* runTriggerRead(mcp, read);
  if (outcome.status !== undefined) {
    yield* journalMcpCall(mcp.journal, {
      _tag: "McpToolCalled",
      eventId: event.eventId,
      catalogId: read.connection,
      tool: read.tool,
      callClass: "Read",
      status: outcome.status,
    });
  }
  if (outcome._tag === "Unread") {
    return { _tag: "Unread" } satisfies InputOutcome;
  }
  yield* keepReadIds(mcp, read, outcome.result.text);
  return {
    _tag: "Input",
    input: { _tag: "Service", readResult: outcome.result },
  } satisfies InputOutcome;
});

interface IntentRunContext {
  readonly run: StoredScriptRun;
  readonly frozen: FrozenSources;
  readonly manifest: ScriptManifest;
}

const runChanges = Effect.fnUntraced(function* runChanges(
  context: IntentRunContext,
  intents: readonly Intent[]
) {
  const { run, frozen } = context;
  const { eventId } = run.event;
  const progress = yield* TurnProgress;
  const read = serviceReadOf(run.script.read);
  const { ran, drafts, tools, trustLevel } = yield* runStoredIntents(
    {
      behavior: run.behavior,
      eventId,
      frozen,
      manifest: context.manifest,
      sourceConnections: read === undefined ? [] : [read.connection],
    },
    intents
  );
  const steps = yield* progress.completedFor(eventId);
  yield* progress.keepReceipt(
    eventId,
    receiptOf({
      tools,
      steps,
      scope: everyChange,
      maxItems: run.behavior.maxReceiptItems,
      labels: yield* targetLabelsOfSteps(tools, eventId, steps),
    }),
    undoableCallsOf(tools, steps)
  );
  const failure = failureOfIntents(ran.map(({ result }) => result));
  yield* endWith(run, {
    failure,
    frozen,
    intents: ran.map(({ trace }) => ({
      callId: trace.callId,
      tool: trace.tool,
      outcome: trace.outcome,
      pendingApprovalId: trace.pendingApprovalId,
    })),
  });
  yield* deliver({
    run,
    text:
      failure === undefined
        ? ranText(run.script.label, drafts.length)
        : runFailedText(run.script.label, failure),
    drafts,
    trustLevel,
  });
});

const finishQuietly = Effect.fnUntraced(function* finishQuietly(
  run: StoredScriptRun,
  frozen: FrozenSources
) {
  yield* endWith(run, { failure: undefined, frozen });
  yield* (yield* Inbox).markDone([run.event]);
});

const recordReads = Effect.fnUntraced(function* recordReads(
  recordRunReads: (
    recordIds: readonly string[],
    eventId: string
  ) => Effect.Effect<void>,
  frozen: FrozenSources,
  eventId: string
) {
  const recordIds = recordIdsOf(frozen);
  yield* recordRunReads(recordIds, eventId);
  yield* (yield* Files).recordTextReadsOfRecords(recordIds, eventId);
});

const runScript = Effect.fnUntraced(function* runScript(run: StoredScriptRun) {
  const { behavior, event, script } = run;
  const { services, mcp } = yield* runServicesOf(behavior);
  const input = yield* conditionInputOf(mcp, run);
  if (input._tag === "Unread") {
    return yield* failedRun(run, "read_failed", undefined);
  }
  yield* services.scriptRuns.recordRunUsage(
    event.eventId,
    behavior.scriptRunCostUsd
  );
  const result = yield* runStoredScriptOver(
    yield* conditionServicesOf(behavior),
    {
      script: script.script,
      input: input.input,
      stored: {
        stableIdPrefix: `${storedScriptIdPrefix}:${script.storedScriptId}`,
        forgetCount: script.forgetCount,
      },
    }
  );
  if (result._tag === "UnknownTrackers" || result._tag === "TooManyRows") {
    return yield* failedRun(run, "read_failed", undefined);
  }
  yield* recordReads(
    services.scriptRuns.recordRunReads,
    result.frozen,
    event.eventId
  );
  if (result._tag === "Failed") {
    return yield* failedRun(run, "script_threw", result.frozen);
  }
  const intents =
    "values" in result.outcome ? (result.outcome.intents ?? []) : [];
  if (intents.length === 0) {
    return yield* finishQuietly(run, result.frozen);
  }
  if (intents.length > behavior.maxIntentsPerRun) {
    return yield* failedRun(run, "too_many_intents", result.frozen);
  }
  const context = { run, frozen: result.frozen, manifest: script.manifest };
  const bounds = yield* boundContextOf(behavior);
  if (firstIntentOutside(script.manifest, bounds, intents) !== undefined) {
    return yield* failedRun(run, "outside_manifest", result.frozen);
  }
  yield* runChanges(context, intents);
});

const skipAtCostLimit = Effect.fnUntraced(function* skipAtCostLimit(
  run: StoredScriptRun,
  resetsAtText: string
) {
  yield* (yield* StoredScripts).endRun(run.event.eventId, {
    state: "failed",
    failureKind: "cost_limit",
    recordIds: [],
  });
  yield* deliver({
    run,
    text: costLimitSkipText(run.script.label, resetsAtText),
    drafts: [],
    trustLevel: run.script.trustLevel,
  });
});

export const runStoredScriptOfSchedule = Effect.fnUntraced(
  function* runStoredScriptOfSchedule(
    context: Omit<StoredScriptRun, "script">,
    action: RunStoredScript
  ) {
    const { behavior, event } = context;
    const inbox = yield* Inbox;
    const scripts = yield* StoredScripts;
    const script = yield* scripts.byId(action.storedScriptId);
    if (Option.isNone(script) || script.value.state !== "active") {
      yield* inbox.markDone([event]);
      return;
    }
    const quietUntil = yield* quietHoursEnd(behavior);
    if (Option.isSome(quietUntil)) {
      yield* holdProactiveMessage({
        event,
        until: quietUntil.value,
        reason: "quiet_hours",
      });
      return;
    }
    const run = { ...context, script: script.value };
    const started = yield* scripts.startRun({
      runEventId: event.eventId,
      storedScriptId: script.value.storedScriptId,
      version: script.value.version,
      trustLevel: script.value.trustLevel,
      recordIds: [],
    });
    if (!started) {
      yield* inbox.markDone([event]);
      return;
    }
    const reached = yield* reachedCostLimit(behavior);
    if (reached !== undefined) {
      return yield* skipAtCostLimit(run, reached.resetsAtText);
    }
    yield* runScript(run);
  }
);
