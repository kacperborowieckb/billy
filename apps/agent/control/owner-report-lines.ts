import { Effect } from "effect";

import { readFailures, renderFailures } from "./failures.ts";
import { readNewestTraces, renderNewestTraces } from "./trace.ts";

export const failedTurnLines = Effect.fnUntraced(function* failedTurnLines({
  shown,
  ...owner
}: {
  readonly shown: boolean;
  readonly workerUrl: string;
  readonly token: string;
  readonly ownerId: string;
}) {
  return shown
    ? [renderFailures(yield* readFailures({ ...owner, since: undefined }))]
    : [];
});

export const newestTraceLines = Effect.fnUntraced(function* newestTraceLines({
  shown,
  ...owner
}: {
  readonly shown: boolean;
  readonly workerUrl: string;
  readonly token: string;
  readonly ownerId: string;
}) {
  return shown
    ? [
        renderNewestTraces(
          yield* readNewestTraces({ ...owner, since: undefined, last: 20 })
        ),
      ]
    : [];
});

export const ownerReportLines = Effect.fnUntraced(function* ownerReportLines({
  failures,
  traces,
  ...owner
}: {
  readonly failures: boolean;
  readonly traces: boolean;
  readonly workerUrl: string;
  readonly token: string;
  readonly ownerId: string;
}) {
  return [
    ...(yield* failedTurnLines({ shown: failures, ...owner })),
    ...(yield* newestTraceLines({ shown: traces, ...owner })),
  ];
});
