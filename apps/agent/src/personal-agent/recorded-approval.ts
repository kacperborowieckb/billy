import type { JSONValue } from "ai";
import { Effect, Schema } from "effect";

import type {
  CallClass,
  InputCallClass,
  OwnerTap,
} from "../approval/call-class.ts";
import type { DecidingDeclaration } from "../approval/deciding-values.ts";
import { fingerprintOfOptionalState } from "../approval/target-fingerprint.ts";
import type { ToolApproval, ToolFailed } from "../model-gateway/agent-tool.ts";
import type { TargetLabel } from "../receipt/target-label.ts";
import type { DeclaredChange } from "../receipt/tool-change.ts";
import type { WorkCall } from "./recorded-tool.ts";

type RecordedApprovalShape<Input, Output, Failure, Target> =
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

export type RecordedToolApproval<Input, Output, Failure, Target> =
  RecordedApprovalShape<Input, Output, Failure, Target> &
    DecidingDeclaration<Input, (input: Input) => CallClass>;

const classDeclarationOf = <Input>(
  declared: DecidingDeclaration<Input, (input: Input) => CallClass>,
  isInput: (value: unknown) => value is Input
): DecidingDeclaration<Input, InputCallClass<Input>> => {
  if (declared.callClass !== "Read") {
    const { callClass, callClassOfInput, decidingValues } = declared;
    return {
      callClass,
      decidingValues,
      ...(callClassOfInput === undefined
        ? {}
        : { callClassOfInput: { isInput, of: callClassOfInput } }),
    };
  }
  return declared.callClassOfInput === undefined
    ? { callClass: declared.callClass }
    : {
        callClass: declared.callClass,
        decidingValues: declared.decidingValues,
        callClassOfInput: { isInput, of: declared.callClassOfInput },
      };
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
    return definition.callClass === "Read"
      ? { callClass: definition.callClass }
      : {
          callClass: definition.callClass,
          decidingValues: definition.decidingValues,
        };
  }
  const { resolve, approvalSummary, actionSummary, targetState } = definition;
  const summaryOf = (textOf: (target: Target) => string) => ({
    isInput,
    of: (input: Input) => resolve(input).pipe(Effect.map(textOf)),
  });
  return {
    ...classDeclarationOf(definition, isInput),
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
