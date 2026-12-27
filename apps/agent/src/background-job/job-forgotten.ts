import { Effect, Option } from "effect";

import { BackgroundJobs } from "./background-jobs.ts";

export const isForgotten = (jobId: string) =>
  BackgroundJobs.pipe(
    Effect.flatMap((jobs) => jobs.byId(jobId)),
    Effect.map(
      Option.match({
        onNone: () => true,
        onSome: ({ status }) => status === "forgotten",
      })
    )
  );
