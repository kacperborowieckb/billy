import { Data, Effect, Schema } from "effect";

import { QueryMissCountsResponseSchema } from "../src/edge/operator-contract.ts";
import type { QueryMissCountsResponse } from "../src/edge/operator-contract.ts";
import { operatorGet } from "./operator-request.ts";

export class QueryMissesNotRead extends Data.TaggedError("QueryMissesNotRead")<{
  readonly status: number;
  readonly detail: string;
}> {
  override get message() {
    return `The Worker did not give the query misses (${this.status}): ${this.detail}`;
  }
}

export const readQueryMisses = Effect.fnUntraced(function* readQueryMisses({
  workerUrl,
  token,
  ownerId,
}: {
  readonly workerUrl: string;
  readonly token: string;
  readonly ownerId: string;
}) {
  const response = yield* operatorGet({
    workerUrl,
    path: "/operator/query-misses",
    token,
    query: { ownerId },
  });
  const body = yield* Effect.promise(() => response.text());
  if (response.status !== 200) {
    return yield* new QueryMissesNotRead({
      status: response.status,
      detail: body,
    });
  }
  return Schema.decodeUnknownSync(
    Schema.fromJsonString(QueryMissCountsResponseSchema)
  )(body);
});

interface MissCountLine {
  readonly label: string;
  readonly count: number;
  readonly firstRecordedAt: string;
  readonly lastRecordedAt: string;
}

const renderCountLine = ({
  label,
  count,
  firstRecordedAt,
  lastRecordedAt,
}: MissCountLine) =>
  `  ${label}: ${count} (first ${firstRecordedAt}, last ${lastRecordedAt})`;

export const renderQueryMisses = ({
  byKind,
  byTracker,
}: QueryMissCountsResponse) => {
  if (byKind.length === 0) {
    return "No query misses.";
  }
  const total = byKind.reduce((sum, { count }) => sum + count, 0);
  return [
    `Query misses: ${total}`,
    "By kind:",
    ...byKind.map(({ kind, ...counts }) =>
      renderCountLine({ label: kind, ...counts })
    ),
    "By Tracker:",
    ...byTracker.map(({ trackerId, ...counts }) =>
      renderCountLine({ label: trackerId ?? "no Tracker", ...counts })
    ),
  ].join("\n");
};
