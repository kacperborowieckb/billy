import { Cause, Effect } from "effect";

import type { ProofLog } from "./proof-log.ts";

export const createCleanupReport = (log: ProofLog) => {
  const problems: string[] = [];
  return {
    problems,
    add: (problem: string) => {
      problems.push(problem);
      log.note(`[proof] LEFT BEHIND: ${problem}`);
    },
  };
};

export type CleanupReport = ReturnType<typeof createCleanupReport>;

export const settle = <A, E, R>(
  report: CleanupReport,
  what: string,
  effect: Effect.Effect<A, E, R>
) =>
  effect.pipe(
    Effect.asVoid,
    Effect.catchCause((cause) =>
      Effect.sync(() => report.add(`${what}. ${Cause.pretty(cause)}`))
    )
  );
