import { Schema } from "effect";

import { SuggestedWatchSchema } from "../goal-watch/suggested-watch-input.ts";
import { effectInputSchema } from "../model-gateway/agent-tool.ts";
import { outcomeTool } from "../model-gateway/outcome-tool.ts";
import {
  maxHelpResultCharacters,
  maxHelpTextCharacters,
} from "../quiet-look/quiet-look-values.ts";
import {
  maxEventTitleCharacters,
  maxGoalJobSources,
} from "./goal-job-values.ts";

const localTime = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/u))
);

const textUpTo = (maxCharacters: number) =>
  Schema.String.pipe(
    Schema.check(Schema.isPattern(/\S/u), Schema.isMaxLength(maxCharacters))
  );

const FoundEventSchema = Schema.Struct({
  title: textUpTo(maxEventTitleCharacters),
  start: localTime.pipe(
    Schema.annotate({
      description:
        "The start in the time zone of the request, as 2026-04-30T18:00.",
    })
  ),
  end: localTime,
  location: Schema.optionalKey(textUpTo(maxEventTitleCharacters)),
});

export type FoundEvent = typeof FoundEventSchema.Type;

export const FinishGoalJobInput = Schema.Struct({
  outcome: Schema.Literals(["result", "nothing_useful"]),
  text: Schema.optionalKey(textUpTo(maxHelpTextCharacters)),
  result: Schema.optionalKey(textUpTo(maxHelpResultCharacters)),
  sources: Schema.optionalKey(
    Schema.Array(Schema.String).pipe(
      Schema.check(Schema.isMaxLength(maxGoalJobSources))
    )
  ),
  event: Schema.optionalKey(FoundEventSchema),
  urgent: Schema.optionalKey(Schema.Boolean),
});

const FinishWithWatchInput = Schema.Struct({
  ...FinishGoalJobInput.fields,
  watch: Schema.optionalKey(SuggestedWatchSchema),
});

const FinishWithUncheckedWatchInput = Schema.Struct({
  ...FinishGoalJobInput.fields,
  watch: Schema.optionalKey(Schema.Unknown),
});

export type FinishGoalJob = typeof FinishGoalJobInput.Type;

export const decodeFinishGoalJob = Schema.decodeUnknownOption(
  Schema.fromJsonString(FinishGoalJobInput)
);

export const finishGoalJobTool = (offersWatch: boolean) =>
  outcomeTool({
    description:
      "End the job with one answer or one draft for the goal, or say that you found nothing useful. An answer needs text and result.",
    inputSchema: offersWatch
      ? effectInputSchema(FinishWithUncheckedWatchInput, FinishWithWatchInput)
      : effectInputSchema(FinishGoalJobInput),
  });
