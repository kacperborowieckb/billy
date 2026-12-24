import type { JSONValue } from "ai";
import { Effect, Schema } from "effect";

import type { TargetLabel, TargetLabelOf } from "../receipt/target-label.ts";
import type { RecordedToolDefinition, WorkCall } from "./recorded-tool.ts";
import type { RanLabel } from "./redacted-label.ts";

type LabelKeepingCall = WorkCall & {
  readonly keepTargetLabel: (label: RanLabel) => Effect.Effect<void>;
};

export const recordedWorkOf = <
  Input extends JSONValue,
  Output extends JSONValue,
  Failure,
  Target,
>(
  definition: RecordedToolDefinition<Input, Output, Failure, Target>,
  input: Input,
  { keepTargetLabel, ...call }: LabelKeepingCall
) =>
  definition.resolve === undefined
    ? definition.work(input, call)
    : definition.resolve(input).pipe(
        Effect.tap((target) => {
          const label = definition.targetLabel?.(target);
          return label?.ran === undefined
            ? Effect.void
            : keepTargetLabel({ ran: label.ran, spoken: label.spoken?.ran });
        }),
        Effect.flatMap((target) => definition.work(target, call))
      );

export const targetLabelReportOf = <
  Input extends JSONValue,
  Output extends JSONValue,
  Failure,
  Target,
>({
  resolve,
  targetLabel,
  inputSchema,
}: RecordedToolDefinition<Input, Output, Failure, Target>): {
  readonly targetLabelOf?: TargetLabelOf;
} =>
  resolve === undefined || targetLabel === undefined
    ? {}
    : {
        targetLabelOf: (input) =>
          Schema.is(inputSchema)(input)
            ? resolve(input).pipe(
                Effect.map(targetLabel),
                Effect.orElseSucceed((): TargetLabel | undefined => undefined)
              )
            : Effect.succeed<TargetLabel | undefined>(undefined),
      };
