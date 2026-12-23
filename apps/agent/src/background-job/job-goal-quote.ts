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

export const alertPartsOf = ({
  startContext,
}: Pick<BackgroundJob, "startContext">) =>
  Option.toArray(
    Option.flatMapNullishOr(startContext, ({ alertText }) => alertText)
  );
