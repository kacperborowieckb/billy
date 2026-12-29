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
import { schedulesWith } from "../schedule/schedules-tool-names.ts";
import { recurrenceText } from "../time/local-time-text.ts";
import { RecurrenceRuleSchema } from "../time/recurrence-rule.ts";
import { TriggerSourcesSchema } from "../trigger/trigger-sources.ts";
import { watchDestinationsOf } from "../trigger/watch-destinations.ts";
import { ownWordsOrFail } from "../trigger/watch-drafts.ts";
import { ManifestInputSchema, manifestWords } from "./script-manifest.ts";
import {
  storedScriptCardOf,
  storedScriptSummaryOf,
} from "./stored-script-card.ts";
import {
  planChange,
  planSetUp,
  stoppedStoredScriptMessage,
  storedScriptControlNeedsOwnerWordsMessage,
  storedScriptNotSetUpMessage,
  unknownStoredScriptMessage,
} from "./stored-script-drafts.ts";
import type {
  StoredScriptDraft,
  StoredScriptToolServices,
  StoredScriptTurn,
} from "./stored-script-drafts.ts";
import {
  requireOwnerTimeZone,
  stopStoredScript,
} from "./stored-script-lifecycle.ts";
import {
  maxStoredScriptLabelCharacters,
  storedScriptToolName,
} from "./stored-script-values.ts";
import { isScheduled } from "./stored-scripts.ts";
import type { ScheduledStoredScript } from "./stored-scripts.ts";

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

const StoredScriptsInput = Schema.Struct({
  op: Schema.Literals(operations),
  storedScriptId: Schema.optionalKey(Schema.String),
  label: Schema.optionalKey(
    Schema.String.pipe(
      Schema.check(
        Schema.isPattern(/\S/u),
        Schema.isMaxLength(maxStoredScriptLabelCharacters)
      )
    )
  ),
  script: Schema.optionalKey(
    Schema.String.pipe(
      Schema.check(
        Schema.isPattern(/\S/u),
        Schema.isMaxLength(maxScriptCharacters)
      )
    )
  ),
  rhythm: Schema.optionalKey(RecurrenceRuleSchema),
  sources: Schema.optionalKey(TriggerSourcesSchema),
  read: Schema.optionalKey(ReadInputSchema),
  tools: Schema.optionalKey(ManifestInputSchema),
  includeStopped: Schema.optionalKey(Schema.Boolean),
});

type StoredScriptsCall = typeof StoredScriptsInput.Type;

type Target =
  | { readonly op: "list"; readonly includeStopped: boolean }
  | { readonly op: "set_up"; readonly draft: StoredScriptDraft }
  | {
      readonly op: "change";
      readonly current: ScheduledStoredScript;
      readonly draft: StoredScriptDraft;
    }
  | {
      readonly op: "resume" | "pause" | "stop";
      readonly current: ScheduledStoredScript;
    };

const cardedOperations: ReadonlySet<string> = new Set([
  "set_up",
  "resume",
  "change",
]);

const callClassOfOperation = ({ op }: StoredScriptsCall): CallClass =>
  cardedOperations.has(op) ? "AlwaysAsk" : "Read";

const alreadyRunningMessage =
  "This Stored Script already runs. Tell the Owner that it goes on. Nothing changed.";

const changedSinceCardMessage =
  "The Stored Script could not change: it was stopped or changed after the card. Nothing changed.";

const storedScriptOf = Effect.fnUntraced(function* storedScriptOf(
  { storedScripts }: StoredScriptToolServices,
  storedScriptId: string | undefined
) {
  const script =
    storedScriptId === undefined
      ? Option.none<ScheduledStoredScript>()
      : Option.filter(yield* storedScripts.byId(storedScriptId), isScheduled);
  return Option.isNone(script) || script.value.state === "proposed"
    ? yield* new ToolFailed({ message: unknownStoredScriptMessage })
    : script.value;
});

const targetOfCall = Effect.fnUntraced(function* targetOfCall(
  services: StoredScriptToolServices,
  turn: StoredScriptTurn,
  call: StoredScriptsCall
) {
  if (call.op === "list") {
    return {
      op: "list",
      includeStopped: call.includeStopped ?? false,
    } satisfies Target;
  }
  if (call.op === "set_up") {
    yield* requireOwnerTimeZone(services);
    return {
      op: "set_up",
      draft: yield* planSetUp(services, turn, call),
    } satisfies Target;
  }
  yield* ownWordsOrFail(turn.burst, storedScriptControlNeedsOwnerWordsMessage);
  const current = yield* storedScriptOf(services, call.storedScriptId);
  if (call.op !== "stop" && current.state === "stopped") {
    return yield* new ToolFailed({ message: stoppedStoredScriptMessage });
  }
  if (call.op === "change") {
    return {
      op: "change",
      current,
      draft: yield* planChange(services, turn, { current, request: call }),
    } satisfies Target;
  }
  if (call.op === "resume" && current.state === "active") {
    return yield* new ToolFailed({ message: alreadyRunningMessage });
  }
  return { op: call.op, current } satisfies Target;
});

const targetOf =
  (services: StoredScriptToolServices, turn: StoredScriptTurn) =>
  (call: StoredScriptsCall): Effect.Effect<Target, ToolFailed> =>
    targetOfCall(services, turn, call).pipe(
      Effect.mapError((failure) =>
        failure instanceof ToolFailed
          ? failure
          : new ToolFailed({ message: storedScriptNotSetUpMessage })
      )
    );

const cardServicesOf = ({ mcp, condition }: StoredScriptToolServices) => ({
  catalog: mcp.catalog,
  routines: condition.stores.routines,
});

const cardOfTarget = Effect.fnUntraced(function* cardOfTarget(
  services: StoredScriptToolServices,
  target: Target,
  access: OwnerSummaryAccess
) {
  switch (target.op) {
    case "set_up": {
      return Option.some(
        yield* storedScriptCardOf(cardServicesOf(services), {
          kind: "set_up",
          next: yield* target.draft.drafted(access),
        })
      );
    }
    case "change": {
      return Option.some(
        yield* storedScriptCardOf(cardServicesOf(services), {
          kind: "change",
          current: target.current,
          next: yield* target.draft.drafted(access),
        })
      );
    }
    case "resume": {
      return Option.some(
        yield* storedScriptCardOf(cardServicesOf(services), {
          kind: "resume",
          current: target.current,
        })
      );
    }
    default: {
      return Option.none();
    }
  }
});

const listedOf = (script: ScheduledStoredScript) => ({
  storedScriptId: script.storedScriptId,
  label: script.label,
  state: script.state,
  runs: recurrenceText(script.start.rhythm),
  changes: manifestWords(script.manifest),
});

const listStoredScripts = Effect.fnUntraced(function* listStoredScripts(
  { storedScripts }: StoredScriptToolServices,
  includeStopped: boolean
) {
  const listed = yield* storedScripts.listIn(
    includeStopped ? ["active", "paused", "stopped"] : ["active", "paused"]
  );
  return { storedScripts: listed.filter(isScheduled).map(listedOf) };
});

const approvedTrustLevelOf = ({ ownerApproval }: WorkCall) =>
  ownerApproval === undefined
    ? Effect.fail(new ToolFailed({ message: storedScriptNotSetUpMessage }))
    : Effect.succeed(ownerApproval.questionTurn.trustLevel);

const runTarget = Effect.fnUntraced(function* runTarget(
  services: StoredScriptToolServices,
  target: Target,
  call: WorkCall
) {
  const { storedScripts } = services;
  switch (target.op) {
    case "list": {
      return yield* listStoredScripts(services, target.includeStopped);
    }
    case "set_up":
    case "change": {
      return yield* new ToolFailed({ message: storedScriptNotSetUpMessage });
    }
    case "resume": {
      return (yield* storedScripts.resume(
        target.current,
        yield* approvedTrustLevelOf(call)
      ))
        ? {
            resumed: target.current.label,
            next: "Say in one short line that it runs again.",
          }
        : yield* new ToolFailed({ message: changedSinceCardMessage });
    }
    case "pause": {
      return (yield* storedScripts.pause(target.current.storedScriptId))
        ? { paused: target.current.label }
        : { changed: false, state: target.current.state };
    }
    case "stop": {
      return (yield* stopStoredScript(
        services,
        target.current,
        call.toolCallId
      ))
        ? { stopped: target.current.label }
        : { changed: false, state: target.current.state };
    }
    default: {
      return target satisfies never;
    }
  }
});

const summaryOfTarget = (target: Target) => {
  switch (target.op) {
    case "list": {
      return "List the Stored Scripts";
    }
    case "set_up": {
      return storedScriptSummaryOf(target.draft);
    }
    case "change": {
      return `Change to: ${storedScriptSummaryOf(target.draft)}`;
    }
    case "resume":
    case "pause":
    case "stop": {
      return `${target.op}: ${storedScriptSummaryOf(target.current)}`;
    }
    default: {
      return target satisfies never;
    }
  }
};

const targetStateOf = (target: Target) =>
  target.op === "change" || target.op === "resume"
    ? {
        version: target.current.version,
        state: target.current.state,
      }
    : undefined;

const description = `Set up repeated work that code runs on a schedule with no AI model, such as "every Sunday at 19:00, move my unfinished tasks to next week". Use it only when the Owner asks for repeated changes in their own words; a repeated message or summary is a Schedule with ${schedulesWith("set")}.
- set_up {label, rhythm, script, tools, sources? or read?}. label: a short name. rhythm: when it runs, for example {"_tag":"Weekly","weekdays":["Sunday"],"time":"19:00"}, as the Owner's local time.
- read {connection, tool, arguments}: one tool of a connected service that only reads. Code sends exactly this call at each run, so the arguments must stay right for each run: no fixed dates; read a wider set and filter it in the script. Call the same tool once with ${callMcpToolToolName} first to learn the shape of its result. sources: the Owner's records instead (trackerIds, notes: true, fileExtracts: true). Leave out both when the script needs no data.
- tools: each tool that the script may change, [{connection, tool, bounds?}]. bounds limit the values, by argument name: { values: [...] }, { minimum, maximum }, { name } for a calendar, database, or page by its name, { days: ["Mon", ...], from: "HH:MM", to: "HH:MM" }, or { daysAhead }. Code refuses any other change at each run.
- script: declares async function run(api) and returns { values: [], intents: [...] }. For read, api.readResult is { text, data }; throw an Error when the result does not have the shape you expect. Each Intent is { tool: "${callMcpToolToolName}", input: { connection, tool, arguments } } with a connection and tool from tools. For sources, api is the api of ${runScriptToolName}.
- Code runs the script once on the real data before the card and refuses an Intent outside tools. The card text is written by code. Each change still asks the Owner at each run, unless a permission allows it without asking or it can be undone.
- When the Owner's words also allow changes without asking, for example "always allow moving dates in Tasks up to 14 days ahead", call ${askForGrantToolName} in the same reply for that tool, with bounds from their words; the Owner chooses each line on one card.
- list {includeStopped?}: the Stored Scripts with storedScriptId, state (active, paused, stopped), when they run, and what they may change. Call it before pause, resume, change, or stop.
- pause {storedScriptId} and stop {storedScriptId}: run at once. A paused one can resume, a stopped one cannot.
- resume {storedScriptId}, change {storedScriptId, label?, rhythm?, script?, tools?, sources? or read?}: give only what changes.
- set_up, resume, and change ask the Owner with a card.`;

export const storedScriptsTool = (
  services: StoredScriptToolServices,
  burst: Option.Option<Burst>,
  eventId: string
): AgentTool => {
  const resolve = targetOf(services, { burst, eventId });
  return recordedTool<StoredScriptsCall, JSONValue, unknown, Target>(
    { eventId, progress: services.progress, redactor: services.redactor },
    {
      name: storedScriptToolName,
      ability: {
        group: "Scripts",
        hint: "Run repeated changes in a connected service on a schedule with no model, when the Owner asks for repeated work in their own words.",
      },
      description,
      inputSchema: StoredScriptsInput,
      callClass: "Read",
      callClassOfInput: callClassOfOperation,
      outsideDestinationsOf: (input) =>
        watchDestinationsOf(services.mcp, input),
      decidingValues: () => Effect.succeed([]),
      change: ({ op }) => {
        if (op === "list") {
          return;
        }
        return changing(
          op === "set_up" ? "new Stored Script" : "change to a Stored Script"
        );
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
              : new ToolFailed({ message: storedScriptNotSetUpMessage })
          )
        ),
      failureMessage: storedScriptNotSetUpMessage,
      work: (target: Target, call) => runTarget(services, target, call),
    }
  );
};
