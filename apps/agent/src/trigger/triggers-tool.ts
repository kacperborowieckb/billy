import type { JSONValue } from "ai";
import { DateTime, Duration, Effect, Option, Schema } from "effect";

import { ownWordsOf } from "../background-job/job-start.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { maxScriptCharacters } from "../code-mode/run-script-tool.ts";
import { runScriptToolName } from "../code-mode/script-api.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import type { AgentTool } from "../model-gateway/agent-tool.ts";
import { markUntrustedContent } from "../notes/note.ts";
import type { Burst } from "../personal-agent/burst.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type {
  RecordedToolServices,
  WorkCall,
} from "../personal-agent/recorded-tool.ts";
import { changing } from "../receipt/tool-change.ts";
import { sha256Hex } from "../sha256-hex.ts";
import { recordIdsOf, runCondition } from "./condition-check.ts";
import type { ConditionResult, ConditionServices } from "./condition-check.ts";
import { TriggerSourcesSchema, watchesNothing } from "./trigger-sources.ts";
import { endDayText, triggerCardOf, triggerSummaryOf } from "./trigger-text.ts";
import {
  maxTriggerLabelCharacters,
  maxTriggerWhenCharacters,
  triggerDays,
  triggerToolName,
} from "./trigger-values.ts";
import type { StoredTrigger, Triggers } from "./triggers.ts";

export const triggerNeedsOwnerWordsMessage =
  "Code did not set up a watch, because no message of this request has words that the Owner wrote. Tell the Owner that you watch something only when they ask for it in their own words. Nothing is watched.";

export const triggerNotSetUpMessage =
  "The watch could not be set up. Tell the Owner that you could not set it up and that nothing is watched.";

export const incompleteSetUpMessage =
  "set_up needs label, when, sources, and script, and the sources need at least one of trackerIds, notes, or fileExtracts. Call it again with all of them.";

const boundedText = (maxLength: number) =>
  Schema.String.pipe(
    Schema.check(Schema.isPattern(/\S/u), Schema.isMaxLength(maxLength))
  );

const TriggersInput = Schema.Struct({
  op: Schema.Literals(["set_up", "list"]),
  label: Schema.optionalKey(boundedText(maxTriggerLabelCharacters)),
  when: Schema.optionalKey(boundedText(maxTriggerWhenCharacters)),
  sources: Schema.optionalKey(TriggerSourcesSchema),
  script: Schema.optionalKey(boundedText(maxScriptCharacters)),
});

type TriggersCall = typeof TriggersInput.Type;

export interface TriggerToolServices extends Omit<
  RecordedToolServices,
  "eventId"
> {
  readonly triggers: Triggers["Service"];
  readonly condition: ConditionServices;
  readonly behavior: Pick<
    BehaviorConfig,
    "pendingApprovalExpiryMillis" | "scriptRunCostUsd"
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

type Target =
  | { readonly op: "list" }
  | { readonly op: "set_up"; readonly trigger: StoredTrigger };

interface SetUpRequest {
  readonly label: string;
  readonly when: string;
  readonly sources: typeof TriggerSourcesSchema.Type;
  readonly script: string;
  readonly goal: string;
}

const setUpRequestOf = (
  { label, when, sources, script }: TriggersCall,
  burst: Option.Option<Burst>
): Effect.Effect<SetUpRequest, ToolFailed> => {
  const goal = Option.flatMap(burst, ownWordsOf);
  if (Option.isNone(goal)) {
    return Effect.fail(
      new ToolFailed({ message: triggerNeedsOwnerWordsMessage })
    );
  }
  return label === undefined ||
    when === undefined ||
    sources === undefined ||
    script === undefined ||
    watchesNothing(sources)
    ? Effect.fail(new ToolFailed({ message: incompleteSetUpMessage }))
    : Effect.succeed({
        label: label.trim(),
        when: when.trim().replace(/[.?!]+$/u, ""),
        sources,
        script,
        goal: goal.value,
      });
};

const triggerIdOf = (
  eventId: string,
  { label, when, sources, script }: SetUpRequest
) =>
  sha256Hex(
    JSON.stringify([
      eventId,
      label,
      when,
      sources.trackerIds ?? [],
      sources.notes ?? false,
      sources.fileExtracts ?? false,
      script,
    ])
  ).pipe(Effect.map((hash) => `watch-${hash.slice(0, 32)}`));

const dryRunFailureOf = (
  result: Exclude<ConditionResult, { readonly _tag: "Matched" }>
) => {
  switch (result._tag) {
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

interface DraftIds {
  readonly eventId: string;
  readonly triggerId: string;
}

const proposeAfterDryRun = Effect.fnUntraced(function* proposeAfterDryRun(
  {
    triggers,
    condition,
    behavior,
    recordRunUsage,
    recordRunReads,
  }: TriggerToolServices,
  { eventId, triggerId }: DraftIds,
  { label, when, sources, script, goal }: SetUpRequest
) {
  yield* recordRunUsage(eventId, behavior.scriptRunCostUsd);
  const result = yield* runCondition(condition, { script, sources });
  if (result._tag !== "Matched") {
    return yield* new ToolFailed({
      message: `The watch was not set up and nothing is watched. ${dryRunFailureOf(result)} Fix it and call ${triggerToolName} set_up again.`,
    });
  }
  const recordIds = recordIdsOf(result.frozen);
  yield* recordRunReads(recordIds, eventId);
  yield* condition.stores.files.recordTextReadsOfRecords(recordIds, eventId);
  const now = yield* DateTime.now;
  yield* triggers.dropProposedBefore(
    DateTime.formatIso(
      DateTime.subtractDuration(
        now,
        Duration.millis(behavior.pendingApprovalExpiryMillis)
      )
    )
  );
  yield* triggers.propose({
    triggerId,
    sourceEventId: eventId,
    trustLevel: result.frozen.trustLevel,
    label,
    whenLine: when,
    goal,
    script,
    sources,
    dryRunMatches: result.matches,
    endsAt: DateTime.formatIso(DateTime.add(now, { days: triggerDays })),
  });
});

const targetOf = (
  services: TriggerToolServices,
  burst: Option.Option<Burst>,
  eventId: string
): ((call: TriggersCall) => Effect.Effect<Target, ToolFailed>) =>
  Effect.fnUntraced(
    function* resolveTarget(call: TriggersCall) {
      if (call.op === "list") {
        return { op: "list" } satisfies Target;
      }
      const request = yield* setUpRequestOf(call, burst);
      const triggerId = yield* triggerIdOf(eventId, request);
      if (Option.isNone(yield* services.triggers.byId(triggerId))) {
        yield* proposeAfterDryRun(services, { eventId, triggerId }, request);
      }
      const trigger = yield* services.triggers.byId(triggerId);
      return Option.isNone(trigger)
        ? yield* new ToolFailed({ message: triggerNotSetUpMessage })
        : ({ op: "set_up", trigger: trigger.value } satisfies Target);
    },
    Effect.mapError((failure) =>
      failure instanceof ToolFailed
        ? failure
        : new ToolFailed({ message: triggerNotSetUpMessage })
    )
  );

const trackerNamesOf = Effect.fnUntraced(function* trackerNamesOf(
  { condition }: TriggerToolServices,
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

const labelForModel = ({ label, trustLevel }: StoredTrigger) =>
  trustLevel === "untrusted" ? markUntrustedContent(label) : label;

const whenForModel = ({ whenLine, trustLevel }: StoredTrigger) =>
  trustLevel === "untrusted" ? markUntrustedContent(whenLine) : whenLine;

const listWatches = Effect.fnUntraced(function* listWatches({
  triggers,
  condition,
}: TriggerToolServices) {
  const now = DateTime.formatIso(yield* DateTime.now);
  const timeZone = yield* condition.timeZone;
  return {
    watches: (yield* triggers.listActive).map((trigger) => ({
      label: labelForModel(trigger),
      when: whenForModel(trigger),
      until: endDayText(trigger, timeZone),
      state: trigger.endsAt > now ? "active" : "ended",
    })),
  };
});

const startWatch = Effect.fnUntraced(function* startWatch(
  { triggers, condition }: TriggerToolServices,
  trigger: StoredTrigger,
  { ownerApproval }: WorkCall
) {
  if (ownerApproval === undefined) {
    return yield* new ToolFailed({ message: triggerNotSetUpMessage });
  }
  yield* triggers.activate(
    trigger.triggerId,
    ownerApproval.questionTurn.trustLevel
  );
  return {
    watching: labelForModel(trigger),
    until: endDayText(trigger, yield* condition.timeZone),
    next: "Say in one short line that you watch it now and until when.",
  };
});

export const triggersTool = (
  services: TriggerToolServices,
  burst: Option.Option<Burst>,
  eventId: string
): AgentTool => {
  const resolve = targetOf(services, burst, eventId);
  return recordedTool<TriggersCall, JSONValue, unknown, Target>(
    { eventId, progress: services.progress, redactor: services.redactor },
    {
      name: triggerToolName,
      description: `Watch the Owner's own records and tell them when something happens, such as "tell me when a new invoice PDF arrives" or "ping me if my sleep average falls below 6 h this week". Use it only when the Owner asks to be told when something happens; a message at a set time is a Schedule.
- set_up {label, when, sources, script}. label: a short name, for example "Invoice PDFs". when: the condition as the end of the sentence "tell you when ...", in the Owner's language, for example "a new invoice PDF arrives". sources: what the check reads: trackerIds, notes: true, fileExtracts: true.
- script: a condition Script with the api of ${runScriptToolName}. Code stores it and runs it after each change of the sources, with no model. It declares async function run(api) and returns { values: matches }. Each match is { key, values }: values holds flat facts that name the thing (text, numbers, true or false). key identifies the thing so that it is told once: the id of a Note or a File for a new item, or a stable text such as "sleep-low" plus the week for a threshold. Return [] when nothing matches, and never return intents. What matches now sends no message, so return all that match, not only new ones.
- Code tries the Script on the data of today and asks the Owner with a card. Nothing is watched before the tap.
- list: the watches of the Owner.`,
      inputSchema: TriggersInput,
      callClass: "Read",
      callClassOfInput: ({ op }) => (op === "set_up" ? "AlwaysAsk" : "Read"),
      decidingValues: () => Effect.succeed([]),
      change: ({ op }) => (op === "set_up" ? changing("new watch") : undefined),
      resolve,
      approvalSummary: (target: Target) =>
        target.op === "set_up"
          ? triggerSummaryOf(target.trigger)
          : "List the watches",
      codeCardOf: (input) =>
        resolve(input).pipe(
          Effect.flatMap((target) =>
            target.op === "set_up"
              ? Effect.all([
                  trackerNamesOf(services, target.trigger),
                  services.condition.timeZone,
                ]).pipe(
                  Effect.map(([names, timeZone]) =>
                    Option.some(triggerCardOf(target.trigger, names, timeZone))
                  )
                )
              : Effect.succeedNone
          ),
          Effect.orElseSucceed(() => Option.none())
        ),
      failureMessage: triggerNotSetUpMessage,
      work: (target: Target, call) =>
        target.op === "list"
          ? listWatches(services)
          : startWatch(services, target.trigger, call),
    }
  );
};
