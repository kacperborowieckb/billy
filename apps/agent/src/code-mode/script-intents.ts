import type { ModelMessage, ToolResultPart } from "ai";
import { Effect } from "effect";

import { startPartToolName } from "../job-part/part-values.ts";
import { toolNotInTurnReason } from "../model-gateway/call-runner.ts";
import type { CallOutcome, NestedCalls } from "../model-gateway/call-runner.ts";
import type { ToolFailed } from "../model-gateway/tool-failed.ts";
import type { RecordedToolServices } from "../personal-agent/recorded-tool.ts";
import {
  currentInputOf,
  currentToolNameOf,
} from "../settings/earlier-setting-calls.ts";
import { runScriptToolName } from "./script-api.ts";
import type { IntentTrace } from "./script-run-trace.ts";
import type { Intent } from "./script-runner.ts";

export const scriptIntentRefusal =
  "A Script cannot ask for run_script, so code did not run it";

export const scriptStartsPartRefusal = `A Script cannot start a search, because the text can hold what the Script read. Code did not run it. Call ${startPartToolName} yourself.`;

export const noCallRunnerRefusal =
  "This Script run cannot run Intents, so code did not run it";

export interface IntentRun {
  readonly scriptCallId: string;
  readonly modelStepKey: number;
  readonly nestedCalls: NestedCalls | undefined;
}

export interface IntentResult {
  readonly tool: string;
  readonly outcome: IntentTrace["outcome"];
  readonly output?: unknown;
  readonly reason?: string;
  readonly pendingApprovalId?: string;
}

interface RanIntent {
  readonly result: IntentResult;
  readonly trace: IntentTrace;
}

export const intentCallIdOf = (scriptCallId: string, index: number) =>
  `${scriptCallId}-intent-${index + 1}`;

const callMessagesOf = (
  {
    callId,
    tool,
    input,
  }: { callId: string; tool: string; input: Intent["input"] },
  output: ToolResultPart["output"]
): readonly ModelMessage[] => [
  {
    role: "assistant",
    content: [{ type: "tool-call", toolCallId: callId, toolName: tool, input }],
  },
  {
    role: "tool",
    content: [
      { type: "tool-result", toolCallId: callId, toolName: tool, output },
    ],
  },
];

const notRunOutputOf = (
  outcome: Exclude<CallOutcome, { readonly _tag: "Ran" }>
): ToolResultPart["output"] =>
  outcome._tag === "WaitsForOwner"
    ? { type: "text", value: outcome.output }
    : { type: "execution-denied", reason: outcome.reason };

const resultOfOutcome = (tool: string, outcome: CallOutcome): IntentResult => {
  switch (outcome._tag) {
    case "Ran": {
      return { tool, outcome: "ran", output: outcome.output };
    }
    case "WaitsForOwner": {
      return {
        tool,
        outcome: "waits_for_owner",
        reason: outcome.output,
        pendingApprovalId: outcome.pendingApprovalId,
      };
    }
    case "Refused": {
      return { tool, outcome: "refused", reason: outcome.reason };
    }
    default: {
      return outcome satisfies never;
    }
  }
};

const failedResult = (tool: string, { message }: ToolFailed): IntentResult => ({
  tool,
  outcome: "failed",
  reason: message,
});

const traceOf = (
  callId: string,
  intent: Intent,
  result: IntentResult
): IntentTrace => ({
  callId,
  tool: intent.tool,
  input: JSON.stringify(intent.input),
  outcome: result.outcome,
  reason: result.reason ?? null,
  pendingApprovalId: result.pendingApprovalId ?? null,
});

const recordNotRunCall = (
  { eventId, progress, redactor }: RecordedToolServices,
  call: { callId: string; tool: string; input: Intent["input"] },
  outcome: CallOutcome
) =>
  outcome._tag === "Ran"
    ? Effect.void
    : progress.recordSteps(
        eventId,
        callMessagesOf(call, notRunOutputOf(outcome)).map((message) =>
          redactor.redactMessage(message)
        )
      );

const refusedBeforeTheRunner = (
  { nestedCalls }: IntentRun,
  { tool }: Intent
) => {
  if (tool === runScriptToolName) {
    return scriptIntentRefusal;
  }
  if (tool === startPartToolName) {
    return scriptStartsPartRefusal;
  }
  if (nestedCalls === undefined) {
    return noCallRunnerRefusal;
  }
  return nestedCalls.holds(tool) ? undefined : toolNotInTurnReason;
};

const currentIntentOf = ({ tool, input, ...intent }: Intent): Intent => ({
  ...intent,
  tool: currentToolNameOf(tool),
  input: currentInputOf(tool, input) as Intent["input"],
});

const runIntent = Effect.fnUntraced(function* runIntent(
  services: RecordedToolServices,
  run: IntentRun,
  { intent, index }: { readonly intent: Intent; readonly index: number }
) {
  const callId = intentCallIdOf(run.scriptCallId, index);
  const refusal = refusedBeforeTheRunner(run, intent);
  if (refusal !== undefined || run.nestedCalls === undefined) {
    const result: IntentResult = {
      tool: intent.tool,
      outcome: "refused",
      reason: refusal ?? noCallRunnerRefusal,
    };
    return { result, trace: traceOf(callId, intent, result) };
  }
  const outcome = yield* run.nestedCalls
    .run({
      toolCallId: callId,
      toolName: intent.tool,
      input: intent.input,
      modelStepKey: run.modelStepKey,
    })
    .pipe(Effect.result);
  if (outcome._tag === "Failure") {
    const result = failedResult(intent.tool, outcome.failure);
    return { result, trace: traceOf(callId, intent, result) };
  }
  yield* recordNotRunCall(
    services,
    { callId, tool: intent.tool, input: intent.input },
    outcome.success
  );
  const result = resultOfOutcome(intent.tool, outcome.success);
  return { result, trace: traceOf(callId, intent, result) } satisfies RanIntent;
});

export const runIntents = (
  services: RecordedToolServices,
  run: IntentRun,
  intents: readonly Intent[]
) =>
  Effect.forEach(intents, (intent, index) =>
    runIntent(services, run, { intent: currentIntentOf(intent), index })
  );

const intentCallIdPattern = /^(?<scriptCallId>.+)-intent-\d+$/u;

export const scriptCallIdOfIntent = (callId: string) =>
  intentCallIdPattern.exec(callId)?.groups?.["scriptCallId"];
