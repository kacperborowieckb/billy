import { env } from "cloudflare:test";
import { Schema } from "effect";
import { describe, expect, it } from "vitest";

import { QueryMissCountsResponseSchema } from "../src/edge/operator-contract.ts";
import { sqlIn } from "./routine-flow.ts";
import { addOwner, sendToEdge } from "./telegram-requests.ts";

const queryMissesRequest = (
  query: string,
  token: string | null = env.OPERATOR_TOKEN
) =>
  sendToEdge(
    new Request(`https://agent.test/operator/query-misses?${query}`, {
      headers: token === null ? {} : { Authorization: `Bearer ${token}` },
    })
  );

const decodeCounts = (body: string) =>
  Schema.decodeUnknownSync(
    Schema.fromJsonString(QueryMissCountsResponseSchema)
  )(body);

interface SeededMiss {
  readonly missId: string;
  readonly kind: string;
  readonly trackerId: string | null;
  readonly recordedAt: string;
}

const seedMiss = (
  ownerId: string,
  { missId, kind, trackerId, recordedAt }: SeededMiss
) =>
  sqlIn(
    ownerId,
    "INSERT INTO query_misses (miss_id, kind, tracker_id, recorded_at) VALUES (?, ?, ?, ?)",
    missId,
    kind,
    trackerId,
    recordedAt
  );

describe("the query misses Operator route", () => {
  it("answers no misses, then counts the misses by kind and by Tracker with the first and last time", async () => {
    const ownerId = await addOwner(7701);
    const query = new URLSearchParams({ ownerId }).toString();
    const before = await queryMissesRequest(query);
    expect(before.status).toBe(200);
    expect(decodeCounts(await before.text())).toStrictEqual({
      byKind: [],
      byTracker: [],
    });
    await seedMiss(ownerId, {
      missId: "m1",
      kind: "correlation",
      trackerId: "tracker-a",
      recordedAt: "2026-12-01T08:00:00.000Z",
    });
    await seedMiss(ownerId, {
      missId: "m2",
      kind: "correlation",
      trackerId: "tracker-b",
      recordedAt: "2026-12-03T08:00:00.000Z",
    });
    await seedMiss(ownerId, {
      missId: "m3",
      kind: "correlation",
      trackerId: null,
      recordedAt: "2026-12-02T08:00:00.000Z",
    });
    await seedMiss(ownerId, {
      missId: "m4",
      kind: "streak_by_group",
      trackerId: "tracker-a",
      recordedAt: "2026-12-04T08:00:00.000Z",
    });

    const after = await queryMissesRequest(query);
    expect(after.status).toBe(200);
    expect(decodeCounts(await after.text())).toStrictEqual({
      byKind: [
        {
          kind: "correlation",
          count: 3,
          firstRecordedAt: "2026-12-01T08:00:00.000Z",
          lastRecordedAt: "2026-12-03T08:00:00.000Z",
        },
        {
          kind: "streak_by_group",
          count: 1,
          firstRecordedAt: "2026-12-04T08:00:00.000Z",
          lastRecordedAt: "2026-12-04T08:00:00.000Z",
        },
      ],
      byTracker: [
        {
          trackerId: "tracker-a",
          count: 2,
          firstRecordedAt: "2026-12-01T08:00:00.000Z",
          lastRecordedAt: "2026-12-04T08:00:00.000Z",
        },
        {
          trackerId: null,
          count: 1,
          firstRecordedAt: "2026-12-02T08:00:00.000Z",
          lastRecordedAt: "2026-12-02T08:00:00.000Z",
        },
        {
          trackerId: "tracker-b",
          count: 1,
          firstRecordedAt: "2026-12-03T08:00:00.000Z",
          lastRecordedAt: "2026-12-03T08:00:00.000Z",
        },
      ],
    });
  });

  it("refuses a request without the Operator token", async () => {
    const ownerId = await addOwner(7703);

    const response = await queryMissesRequest(
      new URLSearchParams({ ownerId }).toString(),
      null
    );

    expect(response.status).toBe(401);
  });

  it("refuses a request with no ownerId and an unknown Owner", async () => {
    const withoutOwner = await queryMissesRequest("");
    const unknownOwner = await queryMissesRequest("ownerId=no-such-owner");

    expect(withoutOwner.status).toBe(400);
    expect(unknownOwner.status).toBe(404);
  });
});
