import { Clock, Effect } from "effect";

import { callMcpToolToolName } from "../mcp/mcp-tool-names.ts";
import type {
  ChosenCall,
  NestedCalls,
  ReadCallOutcome,
} from "../model-gateway/call-runner.ts";
import type { ScriptReadResult } from "../model-gateway/script-read.ts";
import { holdsUntrustedContent } from "../notes/note.ts";
import { readPageToolName } from "../page-read/page-read-names.ts";
import { sha256Hex } from "../sha256-hex.ts";
import { searchWebToolName } from "../web-search/web-search-names.ts";
import { runScriptToolName } from "./script-api.ts";
import type { ScriptReadTrace } from "./script-run-trace.ts";
import type { ScriptReads } from "./script-runner.ts";
import { markedForModel } from "./script-taint.ts";
import type { RunTaint } from "./script-taint.ts";

export const scriptReadToolNames: ReadonlySet<string> = new Set([
  callMcpToolToolName,
  searchWebToolName,
  readPageToolName,
]);

export const scriptReadCallIdOf = (scriptCallId: string, index: number) =>
  `${scriptCallId}-read-${index + 1}`;

export interface ScriptReadRun {
  readonly scriptCallId: string;
  readonly modelStepKey: number;
  readonly nestedCalls: NestedCalls;
}

export interface ScriptReading {
  readonly reads: ScriptReads;
  readonly traces: () => readonly ScriptReadTrace[];
  readonly readOutsideText: () => boolean;
}

const failedRead: ScriptReadResult = { status: "failed", kind: "failed" };

const notAReadTool: ReadCallOutcome = {
  _tag: "Refused",
  call: undefined,
  decision: undefined,
  reason: "make_it_an_intent",
};

export const resultOfOutcome = (outcome: ReadCallOutcome): ScriptReadResult => {
  switch (outcome._tag) {
    case "Ran": {
      return outcome.result ?? failedRead;
    }
    case "NeedsOwner": {
      return { status: "needs_owner" };
    }
    case "Refused": {
      return { status: "refused", reason: outcome.reason };
    }
    case "Failed": {
      return { status: "failed", kind: outcome.kind };
    }
    default: {
      return outcome satisfies never;
    }
  }
};

const reasonOf = (result: ScriptReadResult) => {
  switch (result.status) {
    case "refused": {
      return result.reason;
    }
    case "failed": {
      return result.kind;
    }
    default: {
      return null;
    }
  }
};

const storedInputOf = (call: ChosenCall | undefined) =>
  call === undefined
    ? Effect.succeed(null)
    : call.tool
        .storedInputOf(call.input)
        .pipe(Effect.map((stored) => JSON.stringify(stored)));

const traceOf = Effect.fnUntraced(function* traceOf(
  { callId, tool }: { readonly callId: string; readonly tool: string },
  outcome: ReadCallOutcome,
  result: ScriptReadResult
) {
  const { call } = outcome;
  return {
    callId,
    tool,
    destination: call?.tool.outsideDestinationsOf(call.input)[0] ?? null,
    storedInput: yield* storedInputOf(call),
    decision: outcome.decision ?? null,
    status: result.status,
    reason: reasonOf(result),
    size:
      result.status === "ok"
        ? new TextEncoder().encode(result.text).length
        : null,
    resultHash: result.status === "ok" ? yield* sha256Hex(result.text) : null,
  } satisfies ScriptReadTrace;
});

export const scriptReadingOf = Effect.fnUntraced(function* scriptReadingOf({
  scriptCallId,
  modelStepKey,
  nestedCalls,
}: ScriptReadRun) {
  const runPromise = Effect.runPromiseWith(yield* Effect.context<never>());
  const traces: (ScriptReadTrace | undefined)[] = [];
  let readCount = 0;
  let readOutsideText = false;

  const readOnce = Effect.fnUntraced(function* readOnce(
    tool: string,
    input: unknown
  ) {
    const index = readCount;
    readCount += 1;
    const callId = scriptReadCallIdOf(scriptCallId, index);
    const outcome = scriptReadToolNames.has(tool)
      ? yield* nestedCalls.runRead({
          toolCallId: callId,
          toolName: tool,
          input,
          modelStepKey,
        })
      : notAReadTool;
    if (outcome._tag === "Ran" && holdsUntrustedContent(outcome.output)) {
      readOutsideText = true;
    }
    const result = resultOfOutcome(outcome);
    traces[index] = yield* traceOf({ callId, tool }, outcome, result);
    return result;
  });

  return {
    reads: {
      call: (tool, input) =>
        runPromise(
          readOnce(tool, input).pipe(
            Effect.catchCause(() => Effect.succeed(failedRead))
          )
        ),
    },
    traces: () => traces.filter((trace) => trace !== undefined),
    readOutsideText: () => readOutsideText,
  } satisfies ScriptReading;
});

export interface ScriptRunOfTurn {
  readonly scriptCallId: string;
  readonly modelStepKey: number;
  readonly nestedCalls: NestedCalls | undefined;
  readonly input: unknown;
  readonly taint: RunTaint;
}

export const scriptReadingOfRun = ({
  scriptCallId,
  modelStepKey,
  nestedCalls,
  input,
  taint,
}: ScriptRunOfTurn) => {
  if (nestedCalls?.deadlineAtMillis === undefined) {
    return Effect.succeed(undefined);
  }
  if (taint.trustLevel === "untrusted") {
    nestedCalls.readResult({
      toolCallId: scriptCallId,
      toolName: runScriptToolName,
      input,
      output: markedForModel("", taint),
    });
  }
  return scriptReadingOf({ scriptCallId, modelStepKey, nestedCalls });
};

export const wallMillisOf = Effect.fnUntraced(function* wallMillisOf(
  nestedCalls: NestedCalls | undefined,
  scriptWallMillis: number
) {
  const deadline = nestedCalls?.deadlineAtMillis;
  if (deadline === undefined) {
    return scriptWallMillis;
  }
  return Math.max(0, deadline - (yield* Clock.currentTimeMillis));
});
