import type { ToolApprovalStatus } from "ai";
import { Effect, Option } from "effect";

import {
  approvalUnavailableRefusal,
  waitingOutputOfDraft,
} from "../approval/draft-approval.ts";
import type { DraftOutcome } from "../approval/draft-approval.ts";
import type { ToolResultOfTurn } from "../approval/source-connections.ts";
import type { SettledGateDecision } from "../approval/tool-gate.ts";
import { toolNamed } from "./agent-tool.ts";
import type { AgentTool, AgentTools } from "./agent-tool.ts";
import { callRunnerOf } from "./call-runner.ts";
import type { TurnCalls, TypedCall } from "./call-runner.ts";
import { deferredMarkOf } from "./deferred-mark.ts";
import { invalidInputTextOf } from "./invalid-input-text.ts";
import { alwaysAskReview } from "./tool-approval.ts";
import type { ReviewedCall } from "./tool-approval.ts";
import { askingRefused } from "./tool-host.ts";
import type {
  DecodedInput,
  NamedInput,
  OwnerAsked,
  ToolDeclaration,
  ToolHost,
} from "./tool-host.ts";

const executionOf = ({
  endsModelLoop,
  callClass,
}: AgentTool): ToolDeclaration["execution"] => {
  if (endsModelLoop === true) {
    return "ends_loop";
  }
  return callClass === "Blocked" ? "blocked" : "run";
};

const declarationOf = async ([name, tool]: readonly [
  string,
  AgentTool,
]): Promise<ToolDeclaration> => ({
  name,
  description: tool.description,
  inputSchema: await tool.inputJsonSchema(),
  execution: executionOf(tool),
  choosesInput: tool.chosenInputOf !== undefined,
  ...deferredMarkOf(tool),
});

export const toolDeclarationsOf = (tools: AgentTools) =>
  Effect.promise(() => Promise.all(Object.entries(tools).map(declarationOf)));

const approvalStatusOfDecision = (
  decision: SettledGateDecision
): ToolApprovalStatus => {
  if (decision._tag === "Deny") {
    return { type: "denied", reason: decision.reason };
  }
  if (decision._tag !== "AskOwner") {
    return "not-applicable";
  }
  return decision.reviewerReason === undefined
    ? "user-approval"
    : { type: "user-approval", reason: decision.reviewerReason };
};

const unlessRefused = (
  { refusalOfInput }: AgentTool,
  value: unknown
): Effect.Effect<DecodedInput> =>
  (refusalOfInput?.(value) ?? Effect.succeedNone).pipe(
    Effect.map(
      Option.match({
        onNone: (): DecodedInput => ({ success: true, value }),
        onSome: (error): DecodedInput => ({ success: false, error }),
      })
    )
  );

const decodedInputWith =
  (tools: AgentTools) =>
  ({ toolName, input }: NamedInput): Effect.Effect<DecodedInput> => {
    const tool = toolNamed(tools, toolName);
    if (tool === undefined) {
      return Effect.succeed({ success: true, value: input });
    }
    return Effect.promise(() =>
      Promise.resolve(tool.validateInput(input))
    ).pipe(
      Effect.flatMap((validation) =>
        validation.success
          ? unlessRefused(tool, validation.value)
          : Effect.succeed<DecodedInput>({
              success: false,
              error: invalidInputTextOf(
                tool,
                { toolName, input },
                validation.error
              ),
            })
      )
    );
  };

const ownerAskedOf = (drafted: DraftOutcome): OwnerAsked =>
  drafted._tag === "Drafted"
    ? { _tag: "Waits", output: waitingOutputOfDraft(drafted) }
    : askingRefused(drafted.reason);

export const inProcessToolHost = ({
  tools,
  turnGate,
  deadlineAtMillis,
}: TurnCalls): ToolHost => {
  const runner = callRunnerOf({ tools, turnGate, deadlineAtMillis });
  const callReview = turnGate.callReview ?? alwaysAskReview;
  let callsOfStep: { result?: ToolResultOfTurn }[] = [];

  const run = (call: TypedCall) =>
    Effect.suspend(() => {
      const callOfStep: { result?: ToolResultOfTurn } = {};
      callsOfStep.push(callOfStep);
      return runner.runDecided(call).pipe(
        Effect.tap((output) =>
          Effect.sync(() => {
            callOfStep.result = {
              toolCallId: call.toolCallId,
              toolName: call.toolName,
              input: call.input,
              output,
            };
          })
        )
      );
    });

  const endStep = Effect.sync(() => {
    const results = callsOfStep.flatMap(({ result }) =>
      result === undefined ? [] : [result]
    );
    callsOfStep = callsOfStep.filter(({ result }) => result === undefined);
    turnGate.trust.readToolResults(results);
    return { stopsTurn: callReview.stopsTurn() };
  });

  return {
    declarations: toolDeclarationsOf(tools),
    decodeInput: decodedInputWith(tools),
    chooseInput: ({ toolName, input }) =>
      toolNamed(tools, toolName)?.chosenInputOf?.(input) ??
      Effect.succeed(input),
    approvalStatusOf: (call: ReviewedCall) =>
      runner.decisionOf(call).pipe(
        Effect.map(
          Option.match({
            onNone: (): ToolApprovalStatus => "not-applicable",
            onSome: approvalStatusOfDecision,
          })
        )
      ),
    run,
    askOwner: (call) =>
      turnGate.askOwner === undefined
        ? Effect.succeed(askingRefused(approvalUnavailableRefusal))
        : turnGate.askOwner(call).pipe(Effect.map(ownerAskedOf)),
    endStep,
  };
};
