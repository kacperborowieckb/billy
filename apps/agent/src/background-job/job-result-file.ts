import { Option } from "effect";

import type { JobStartContext } from "./job-start-context.ts";

const resultFileNameCharacters = 60;

export const resultFileNameOf = (
  startContext: Option.Option<JobStartContext>
) => {
  const goal = startContext.pipe(
    Option.map(({ goal: text }) => text.trim()),
    Option.filter((text) => text !== ""),
    Option.map((text) =>
      text.length > resultFileNameCharacters
        ? `${text.slice(0, resultFileNameCharacters)}…`
        : text
    )
  );
  return Option.match(goal, {
    onNone: () => "Result of a Background Job",
    onSome: (text) => `Result of a Background Job: ${text}`,
  });
};

export const resultFileSourceSuffix = ":result";

export const resultFileSourceEventIdOf = (jobId: string) =>
  `${jobId}${resultFileSourceSuffix}`;
