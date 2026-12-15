import type { JSONValue } from "ai";
import { Effect, Option, Schema } from "effect";

import type { OwnerSummaryAccess } from "../approval/approval-summary.ts";
import { askForGrantToolName } from "../approval/ask-for-grant-tool-name.ts";
import type { CallClass } from "../approval/call-class.ts";
import { maxScriptCharacters } from "../code-mode/run-script-tool.ts";
import { runScriptToolName } from "../code-mode/script-api.ts";
import { callMcpToolToolName } from "../mcp/mcp-tool-names.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import type { AgentTool } from "../model-gateway/agent-tool.ts";
import type { Burst } from "../personal-agent/burst.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { WorkCall } from "../personal-agent/recorded-tool.ts";
import { changing } from "../receipt/tool-change.ts";
import { PeriodSchema } from "../routine/routine-period.ts";
import { startFireAction } from "../stored-script/fire-action.ts";
import { ManifestInputSchema } from "../stored-script/script-manifest.ts";
import { storedScriptToolName } from "../stored-script/stored-script-values.ts";
import { ensurePageWatchRoom } from "./page-watch-limit.ts";
import { watchCardOf, watchedServiceOf } from "./trigger-card.ts";
import { isPageWatchRead, serviceReadOf } from "./trigger-read.ts";
import { TriggerSourcesSchema } from "./trigger-sources.ts";
import { endDayText, triggerSummaryOf } from "./trigger-text.ts";
import {
  maxActivePageWatches,
  maxTriggerLabelCharacters,
  maxTriggerWhenCharacters,
  triggerDays,
  triggerToolName,
} from "./trigger-values.ts";
import type { StoredTrigger } from "./triggers.ts";
import { watchDestinationsOf } from "./watch-destinations.ts";
import { ownWordsOrFail, planChange, planSetUp } from "./watch-drafts.ts";
import type {
  TriggerToolServices,
  WatchDraft,
  WatchTurn,
} from "./watch-drafts.ts";
import { labelForModel, listWatches, liveStateOf } from "./watch-listing.ts";
import {
  controlNeedsOwnerWordsMessage,
  stoppedWatchMessage,
  triggerNotSetUpMessage,
  unknownWatchMessage,
} from "./watch-messages.ts";

export const notConnectedWatchMessage = (service: string) =>
  `${service} is not connected, so the watch stays paused. Code adds a button to connect it after your reply. Tell the Owner to tap it and then to ask again.`;

export const alreadyRunningWatchMessage =
  "This watch already runs. Tell the Owner that it goes on. Nothing changed.";

const boundedText = (maxLength: number) =>
  Schema.String.pipe(
    Schema.check(Schema.isPattern(/\S/u), Schema.isMaxLength(maxLength))
  );

const operations = [
  "set_up",
  "list",
  "pause",
  "resume",
  "change",
  "stop",
] as const;

const ReadInputSchema = Schema.Struct({
  connection: Schema.optionalKey(Schema.String),
  tool: Schema.String,
  arguments: Schema.optionalKey(Schema.Record(Schema.String, Schema.Json)),
});

const PageInputSchema = Schema.Struct({ url: Schema.String });

const ActInputSchema = Schema.Struct({
  script: boundedText(maxScriptCharacters),
  tools: ManifestInputSchema,
});

const TriggersInput = Schema.Struct({
  op: Schema.Literals(operations),
  watchId: Schema.optionalKey(Schema.String),
  label: Schema.optionalKey(boundedText(maxTriggerLabelCharacters)),
  when: Schema.optionalKey(boundedText(maxTriggerWhenCharacters)),
  sources: Schema.optionalKey(TriggerSourcesSchema),
  read: Schema.optionalKey(ReadInputSchema),
  page: Schema.optionalKey(PageInputSchema),
  script: Schema.optionalKey(boundedText(maxScriptCharacters)),
  endDay: Schema.optionalKey(PeriodSchema),
  act: Schema.optionalKey(ActInputSchema),
  includeStopped: Schema.optionalKey(Schema.Boolean),
});

type TriggersCall = typeof TriggersInput.Type;

type Target =
  | { readonly op: "list"; readonly includeStopped: boolean }
  | { readonly op: "set_up"; readonly draft: WatchDraft }
  | {
      readonly op: "change";
      readonly trigger: StoredTrigger;
      readonly draft: WatchDraft;
    }
  | {
      readonly op: "resume";
      readonly trigger: StoredTrigger;
      readonly signInId: string | undefined;
    }
  | {
      readonly op: "pause" | "stop";
      readonly trigger: StoredTrigger;
    };

const cardedOperations: ReadonlySet<string> = new Set([
  "set_up",
  "resume",
  "change",
]);

const callClassOfOperation = ({ op }: TriggersCall): CallClass =>
  cardedOperations.has(op) ? "AlwaysAsk" : "Read";

const watchOf = Effect.fnUntraced(function* watchOf(
  { triggers }: TriggerToolServices,
  watchId: string | undefined
) {
  const trigger =
    watchId === undefined
      ? Option.none<StoredTrigger>()
      : yield* triggers.byId(watchId);
  return Option.isNone(trigger) || trigger.value.state === "proposed"
    ? yield* new ToolFailed({ message: unknownWatchMessage })
    : trigger.value;
});

const resumeTargetOf = Effect.fnUntraced(function* resumeTargetOf(
  services: TriggerToolServices,
  { eventId }: WatchTurn,
  trigger: StoredTrigger
) {
  const { mcp } = services;
  if ((yield* liveStateOf(trigger)) === "active") {
    return yield* new ToolFailed({ message: alreadyRunningWatchMessage });
  }
  if (trigger.read !== undefined && isPageWatchRead(trigger.read)) {
    yield* ensurePageWatchRoom(services.triggers, trigger.triggerId);
  }
  const connection = serviceReadOf(trigger.read)?.connection;
  if (connection !== undefined && mcp.states.get(connection) !== "ready") {
    yield* mcp.requestConnect(eventId, connection).pipe(Effect.orDie);
    return yield* new ToolFailed({
      message: notConnectedWatchMessage(
        watchedServiceOf(mcp.catalog, connection).name
      ),
    });
  }
  return {
    op: "resume",
    trigger,
    signInId:
      connection === undefined ? undefined : mcp.signIns.get(connection),
  } satisfies Target;
});

const targetOfCall = Effect.fnUntraced(function* targetOfCall(
  services: TriggerToolServices,
  turn: WatchTurn,
  call: TriggersCall
) {
  if (call.op === "list") {
    return {
      op: "list",
      includeStopped: call.includeStopped ?? false,
    } satisfies Target;
  }
  if (call.op === "set_up") {
    return {
      op: "set_up",
      draft: yield* planSetUp(services, turn, call),
    } satisfies Target;
  }
  yield* ownWordsOrFail(turn.burst, controlNeedsOwnerWordsMessage);
  const trigger = yield* watchOf(services, call.watchId);
  if (call.op !== "stop" && trigger.state === "stopped") {
    return yield* new ToolFailed({ message: stoppedWatchMessage });
  }
  if (call.op === "change") {
    return {
      op: "change",
      trigger,
      draft: yield* planChange(services, turn, {
        current: trigger,
        request: call,
      }),
    } satisfies Target;
  }
  if (call.op === "resume") {
    return yield* resumeTargetOf(services, turn, trigger);
  }
  return { op: call.op, trigger } satisfies Target;
});

const targetOf =
  (services: TriggerToolServices, turn: WatchTurn) =>
  (call: TriggersCall): Effect.Effect<Target, ToolFailed> =>
    targetOfCall(services, turn, call).pipe(
      Effect.mapError((failure) =>
        failure instanceof ToolFailed
          ? failure
          : new ToolFailed({ message: triggerNotSetUpMessage })
      )
    );

const cardOfTarget = Effect.fnUntraced(function* cardOfTarget(
  services: TriggerToolServices,
  target: Target,
  access: OwnerSummaryAccess
) {
  switch (target.op) {
    case "set_up": {
      return Option.some(
        yield* watchCardOf(services, {
          kind: "set_up",
          next: yield* target.draft.drafted(access),
        })
      );
    }
    case "change": {
      return Option.some(
        yield* watchCardOf(services, {
          kind: "change",
          current: target.trigger,
          next: yield* target.draft.drafted(access),
        })
      );
    }
    case "resume": {
      return Option.some(
        yield* watchCardOf(services, {
          kind: "resume",
          current: target.trigger,
          hasEnded: (yield* liveStateOf(target.trigger)) === "ended",
        })
      );
    }
    default: {
      return Option.none();
    }
  }
});

const watchingNow = Effect.fnUntraced(function* watchingNow(
  { triggers, condition }: TriggerToolServices,
  { triggerId }: StoredTrigger
) {
  const trigger = yield* triggers.byId(triggerId);
  if (Option.isNone(trigger)) {
    return yield* new ToolFailed({ message: triggerNotSetUpMessage });
  }
  return {
    watching: labelForModel(trigger.value),
    until: endDayText(trigger.value, yield* condition.timeZone),
    next: "Say in one short line that you watch it now and until when.",
  };
});

const approvedTrustLevelOf = ({ ownerApproval }: WorkCall) =>
  ownerApproval === undefined
    ? Effect.fail(new ToolFailed({ message: triggerNotSetUpMessage }))
    : Effect.succeed(ownerApproval.questionTurn.trustLevel);

const changedSinceCardMessage =
  "The watch could not change: it was stopped, changed, or its end date passed after the card. Nothing changed.";

const recordWatchOf = (draft: WatchDraft) =>
  draft.drafted(undefined).pipe(
    Effect.filterOrFail(
      (trigger) => trigger.read === undefined,
      () => new ToolFailed({ message: triggerNotSetUpMessage })
    )
  );

const runTarget = Effect.fnUntraced(function* runTarget(
  services: TriggerToolServices,
  target: Target,
  call: WorkCall
) {
  const { triggers } = services;
  switch (target.op) {
    case "list": {
      return yield* listWatches(services, target.includeStopped);
    }
    case "set_up": {
      const next = yield* recordWatchOf(target.draft);
      const trustLevel = yield* approvedTrustLevelOf(call);
      yield* triggers.activate(next, trustLevel);
      yield* startFireAction(services, next.fireAction, trustLevel);
      return yield* watchingNow(services, next);
    }
    case "change": {
      const next = yield* recordWatchOf(target.draft);
      const trustLevel = yield* approvedTrustLevelOf(call);
      const applied = yield* triggers.applyVersion(
        target.trigger.triggerId,
        next.version,
        trustLevel
      );
      if (!applied) {
        return yield* new ToolFailed({ message: changedSinceCardMessage });
      }
      yield* startFireAction(services, next.fireAction, trustLevel);
      return yield* watchingNow(services, next);
    }
    case "resume": {
      yield* approvedTrustLevelOf(call);
      return (yield* triggers.resume(target.trigger.triggerId, target.signInId))
        ? yield* watchingNow(services, target.trigger)
        : yield* new ToolFailed({ message: changedSinceCardMessage });
    }
    case "pause": {
      return (yield* triggers.pause(target.trigger.triggerId))
        ? { paused: labelForModel(target.trigger) }
        : { changed: false, state: yield* liveStateOf(target.trigger) };
    }
    case "stop": {
      return (yield* triggers.stop(target.trigger.triggerId))
        ? { stopped: labelForModel(target.trigger) }
        : { changed: false, state: target.trigger.state };
    }
    default: {
      return target satisfies never;
    }
  }
});

const summaryOfTarget = (target: Target) => {
  switch (target.op) {
    case "list": {
      return "List the watches";
    }
    case "set_up": {
      return triggerSummaryOf(target.draft);
    }
    case "change": {
      return `Change the watch to: ${triggerSummaryOf(target.draft)}`;
    }
    case "resume": {
      return `Resume: ${triggerSummaryOf(target.trigger)}`;
    }
    case "pause":
    case "stop": {
      return `${target.op === "pause" ? "Pause" : "Stop"}: ${triggerSummaryOf(target.trigger)}`;
    }
    default: {
      return target satisfies never;
    }
  }
};

const targetStateOf = (target: Target) =>
  target.op === "change" || target.op === "resume"
    ? {
        version: target.trigger.version,
        stopped: target.trigger.state === "stopped",
        ...(target.op === "resume" && target.signInId !== undefined
          ? { signInId: target.signInId }
          : {}),
      }
    : undefined;

export const triggersTool = (
  services: TriggerToolServices,
  burst: Option.Option<Burst>,
  eventId: string
): AgentTool => {
  const resolve = targetOf(services, { burst, eventId });
  return recordedTool<TriggersCall, JSONValue, unknown, Target>(
    { eventId, progress: services.progress, redactor: services.redactor },
    {
      name: triggerToolName,
      ability: {
        group: "Watches",
        hint: 'Tell the Owner when something happens in their own records, on a web page, or in a connected service, also when they word it as "let me know", and list, change, or stop a watch.',
      },
      description: `Watch the Owner's own records, a connected service, or a web page and tell them when something happens, such as "tell me when a new invoice PDF arrives", "tell me when a meeting with Ana appears in my calendar", or "tell me when the price on this page drops under 800 PLN". Use it only when the Owner asks to be told when something happens; a message at a set time is a Schedule.
- set_up {label, when, script, exactly one of sources, read, or page, endDay?}. label: a short name, for example "Invoice PDFs". when: the condition as the end of the sentence "tell you when ...", in the Owner's language, for example "a new invoice PDF arrives". endDay: the last day as YYYY-MM-DD, only when the Owner asks for one; without it the watch ends after ${triggerDays} days.
- sources: the Owner's records that the check reads: trackerIds, notes: true, fileExtracts: true.
- read {connection, tool, arguments}: one tool of a connected service that only reads. Code sends exactly this call at each check until the watch ends, so the arguments must stay right for ${triggerDays} days: no time window that ends sooner. Call the same tool once with ${callMcpToolToolName} first to learn the shape of its result.
- page {url}: one web page that code reads about every hour, with no model, until the watch ends. Give the URL exactly as the Owner wrote it or as a search_web or read_page result gave it. Read the page once with read_page first to learn its text. At most ${maxActivePageWatches} page watches run at once.
- script: a condition Script. Code stores it and runs it with no model: after each change of the sources, or after each read. It declares async function run(api) and returns { values: matches }. For sources, api is the api of ${runScriptToolName}. For read, api.readResult is { text, data }: the text of the result, and the parsed JSON or null; throw an Error when the result does not have the shape you expect, so that a bad answer is never read as nothing. For page, api.readResult is { text, data: null }: text is the page as Markdown; throw an Error when you cannot find the value on the page (for example no price), so that a changed or blocked page never tells the Owner anything. Each match is { key, values }: values holds flat facts that name the thing (text, numbers, true or false). key identifies the thing so that it is told once: the id of the item, or a stable text such as "sleep-low" plus the week for a threshold. Return { values: [] } when nothing matches, and never return intents. What matches now sends no message, so return all that match, not only new ones.
- act {script, tools}: only when the Owner asks the watch to change something each time it finds a match, for example "when my gym posts next week's classes, put Tuesday yoga in my Personal calendar". Then code runs this Stored Script on each new match in place of a Turn of yours, with no AI model. tools: each tool that the script may change, [{connection, tool, bounds?}], with bounds as in ${storedScriptToolName}. script declares async function run(api) and returns { values: [], intents: [...] }; api.fire is the match { key, values }. Each Intent is { tool: "${callMcpToolToolName}", input: { connection, tool, arguments } } with a connection and tool from tools. Code runs the script on the first match of now before the card and refuses an Intent outside tools. When the Owner's words also allow these changes without asking, call ${askForGrantToolName} in the same reply.
- list {includeStopped?}: the watches of the Owner with watchId, state (active, paused, ended), and last day. Call it before pause, resume, change, or stop. includeStopped: true also gives the stopped ones, only to forget them.
- pause {watchId} and stop {watchId}: run at once. A paused watch can resume, a stopped one cannot.
- resume {watchId}: a paused or ended watch runs again. A watch that code paused shows pausedBecause. After a new connection of its service, resume it. When its check stopped working, use change with a new script, and give read again for a service.
- change {watchId, label?, when?, sources?, read?, page?, script?, endDay?, act?}: give only what changes. Change the script when the condition changes, and act when what it changes on a match changes.
- set_up, resume, and change ask the Owner with a card. Nothing new runs before the tap.`,
      inputSchema: TriggersInput,
      callClass: "Read",
      callClassOfInput: callClassOfOperation,
      outsideDestinationsOf: (input) =>
        watchDestinationsOf(services.mcp, input),
      decidingValues: () => Effect.succeed([]),
      change: ({ op }) => {
        if (op === "list") {
          return;
        }
        return changing(op === "set_up" ? "new watch" : "change to a watch");
      },
      resolve,
      approvalSummary: summaryOfTarget,
      targetState: targetStateOf,
      codeCardOf: (input, access) =>
        resolve(input).pipe(
          Effect.flatMap((target) => cardOfTarget(services, target, access)),
          Effect.mapError((failure) =>
            failure instanceof ToolFailed
              ? failure
              : new ToolFailed({ message: triggerNotSetUpMessage })
          )
        ),
      failureMessage: triggerNotSetUpMessage,
      work: (target: Target, call) => runTarget(services, target, call),
    }
  );
};
