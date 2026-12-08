import { textArgument, valueArgument } from "../approval/deciding-values.ts";
import { LocalDueTimeSchema } from "../time/local-due-time.ts";
import { RecurrenceRuleSchema } from "../time/recurrence-rule.ts";
import type { RecurrenceRule } from "../time/recurrence-rule.ts";
import type { ScheduleActionInputSchema } from "./schedule-action-input.ts";

export const scheduleActionArguments = (
  action: typeof ScheduleActionInputSchema.Type | undefined
) => {
  if (action === undefined) {
    return [];
  }
  return action._tag === "SendText"
    ? textArgument("action.text", action.text)
    : textArgument("action.prompt", action.prompt);
};

export const scheduleDueArguments = ({
  localDueTime,
  repeat,
}: {
  readonly localDueTime?: string | undefined;
  readonly repeat?: RecurrenceRule | undefined;
}) => [
  ...valueArgument("localDueTime", LocalDueTimeSchema, localDueTime),
  ...valueArgument("repeat", RecurrenceRuleSchema, repeat),
];
