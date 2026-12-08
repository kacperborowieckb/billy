import type { JSONValue } from "ai";
import { Effect, Schema } from "effect";

import type { CallClass, OwnerTap } from "../approval/call-class.ts";
import { fingerprintOfOptionalState } from "../approval/target-fingerprint.ts";
import type { ToolApproval, ToolFailed } from "../model-gateway/agent-tool.ts";
import type { TargetLabel } from "../receipt/target-label.ts";
import type { DeclaredChange } from "../receipt/tool-change.ts";
import type { WorkCall } from "./recorded-tool.ts";

export type RecordedToolApproval<Input, Output, Failure, Target> =
  | {
      readonly callClass: "Read";
      readonly callClassOfInput?: undefined;
      readonly resolve?: undefined;
      readonly approvalSummary?: undefined;
      readonly actionSummary?: undefined;
      readonly targetState?: undefined;
      readonly targetLabel?: undefined;
      readonly change?: undefined;
      readonly work: (
        input: Input,
        call: WorkCall
      ) => Effect.Effect<Output, Failure>;
    }
  | {
      readonly callClass: "AlwaysAsk";
      readonly ownerTap: "InTheRun" | "BeforeEveryRun";
      readonly callClassOfInput?: undefined;
      readonly resolve?: undefined;
      readonly approvalSummary?: undefined;
      readonly actionSummary?: undefined;
      readonly targetState?: undefined;
      readonly targetLabel?: undefined;
      readonly change?: undefined;
      readonly work: (
        input: Input,
        call: WorkCall
      ) => Effect.Effect<Output, Failure>;
    }
  | {
      readonly callClass: CallClass;
      readonly callClassOfInput?: (input: Input) => CallClass;
      readonly resolve: (input: Input) => Effect.Effect<Target, ToolFailed>;
      readonly approvalSummary: (target: Target) => string;
      readonly actionSummary?: (target: Target) => string;
      readonly targetState?: (target: Target) => JSONValue | undefined;
      readonly targetLabel?: (target: Target) => TargetLabel;
      readonly change: DeclaredChange<Input>;
      readonly work: (
        target: Target,
        call: WorkCall
      ) => Effect.Effect<Output, Failure>;
    };

export const approvalOf = <
  Input extends JSONValue,
  Output extends JSONValue,
  Failure,
  Target,
>(
  definition: RecordedToolApproval<Input, Output, Failure, Target> & {
    readonly inputSchema: Schema.Codec<Input, unknown>;
  }
): ToolApproval<Input> => {
  const isInput = Schema.is(definition.inputSchema);
  if (definition.approvalSummary === undefined) {
    return { callClass: definition.callClass };
  }
  const { resolve, approvalSummary, actionSummary, targetState } = definition;
  const summaryOf = (textOf: (target: Target) => string) => ({
    isInput,
    of: (input: Input) => resolve(input).pipe(Effect.map(textOf)),
  });
  return {
    callClass: definition.callClass,
    ...(definition.callClassOfInput === undefined
      ? {}
      : {
          callClassOfInput: { isInput, of: definition.callClassOfInput },
        }),
    approvalSummary: summaryOf(approvalSummary),
    ...(actionSummary === undefined
      ? {}
      : { actionSummary: summaryOf(actionSummary) }),
    ...(targetState === undefined
      ? {}
      : {
          targetFingerprint: {
            isInput,
            of: (input: Input) =>
              resolve(input).pipe(
                Effect.flatMap((target) =>
                  fingerprintOfOptionalState(targetState(target))
                )
              ),
          },
        }),
  };
};

export const ownerTapDeclarationsOf = <Input>({
  inputSchema,
  ownerTap,
  ownerTapOfInput,
}: {
  readonly inputSchema: Schema.Codec<Input, unknown>;
  readonly ownerTap?: OwnerTap | undefined;
  readonly ownerTapOfInput?:
    | ((input: Input) => OwnerTap | undefined)
    | undefined;
}) => ({
  ...(ownerTap === undefined ? {} : { ownerTap }),
  ...(ownerTapOfInput === undefined
    ? {}
    : {
        ownerTapOfInput: {
          isInput: Schema.is(inputSchema),
          of: ownerTapOfInput,
        },
      }),
});
