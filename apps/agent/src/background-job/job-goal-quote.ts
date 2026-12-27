import { Option } from "effect";

import type { BackgroundJob } from "./background-jobs.ts";

const quotedGoalCharacters = 200;

export const quotedGoalOf = ({
  startContext,
}: Pick<BackgroundJob, "startContext">) =>
  Option.match(startContext, {
    onNone: () => "",
    onSome: ({ goal }) =>
      goal.length > quotedGoalCharacters
        ? `${goal.slice(0, quotedGoalCharacters)}…`
        : goal,
  });

const reasonOfOrigin = {
  owner_message: undefined,
  schedule: "For your scheduled task",
  trigger: "For your watch",
  goal_plan: "For your goal",
} as const satisfies Record<BackgroundJob["origin"], string | undefined>;

export const reasonPartsOf = (
  job: Pick<BackgroundJob, "origin" | "startContext">
) => {
  const alert = alertPartsOf(job);
  const reason = reasonOfOrigin[job.origin];
  const goal = quotedGoalOf(job);
  return alert.length > 0 || reason === undefined || goal === ""
    ? alert
    : [`${reason} "${goal}":`];
};

export const alertPartsOf = ({
  startContext,
}: Pick<BackgroundJob, "startContext">) =>
  Option.toArray(
    Option.flatMapNullishOr(startContext, ({ alertText }) => alertText)
  );
