import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Claim } from "../src/edge/operator-contract.ts";
import {
  makeClaimLink,
  readClaim,
  waitForClaim,
  waitForFirstMessage,
} from "./claim.ts";

const wait = {
  workerUrl: "https://billy.test",
  token: "operator-token",
  timeout: "1 minute",
} as const;

const claimed = (
  firstMessage: Extract<Claim, { state: "claimed" }>["firstMessage"]
): Claim => ({ state: "claimed", ownerId: "owner-1", firstMessage });

const waiting: Claim = {
  state: "waiting",
  expiresAt: "2027-01-02T00:00:00.000Z",
};

const answerInTurn = (
  answers: readonly (Claim | { readonly status: number } | "offline")[]
) => {
  const pending = [...answers];
  vi.spyOn(globalThis, "fetch").mockImplementation(() => {
    const answer = pending.length > 1 ? pending.shift() : pending[0];
    if (answer === "offline") {
      return Promise.reject(new TypeError("offline"));
    }
    return Promise.resolve(
      answer !== undefined && "status" in answer
        ? Response.json({ error: "no" }, { status: answer.status })
        : Response.json(answer)
    );
  });
};

const settled = async <Value, Failure>(work: Effect.Effect<Value, Failure>) => {
  const result = Effect.runPromise(Effect.result(work));
  await vi.advanceTimersByTimeAsync(61_000);
  return await result;
};

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("The wait for the first Owner", () => {
  it("goes on while the Worker does not answer, and ends with the Owner", async () => {
    answerInTurn([
      waiting,
      { status: 503 },
      "offline",
      claimed({ state: "waiting" }),
    ]);

    expect(await settled(waitForClaim(wait))).toMatchObject({
      success: { ownerId: "owner-1" },
    });
  });

  it("ends with the first message", async () => {
    answerInTurn([claimed({ state: "waiting" }), claimed({ state: "sent" })]);

    expect(await settled(waitForFirstMessage(wait))).toMatchObject({
      _tag: "Success",
    });
  });

  it.each([
    ["link_not_usable", waitForClaim, { state: "expired", expiresAt: "" }],
    ["link_not_usable", waitForClaim, { state: "owned_without_claim" }],
    ["refused", waitForClaim, { status: 401 }],
    ["not_found", waitForClaim, { status: 404 }],
    ["timed_out", waitForClaim, waiting],
    ["timed_out", waitForFirstMessage, claimed({ state: "waiting" })],
    [
      "first_message_failed",
      waitForFirstMessage,
      claimed({ state: "failed", failure: null }),
    ],
  ] as const)("fails with %s", async (reason, waitFor, answer) => {
    answerInTurn([answer]);

    expect(await settled<unknown, unknown>(waitFor(wait))).toMatchObject({
      failure: { _tag: "ClaimFailed", reason },
    });
  });

  it("fails with a reason for an unknown answer and for a URL that is not https", async () => {
    answerInTurn([{ status: 200 }]);

    expect(await settled(readClaim(wait))).toMatchObject({
      failure: { reason: "unknown_answer" },
    });
    expect(
      await settled(readClaim({ ...wait, workerUrl: "http://billy.test" }))
    ).toMatchObject({ failure: { reason: "refused" } });
  });

  it("sends the time zone of this computer with the request for a link", async () => {
    answerInTurn([{ status: 409 }]);

    await settled(makeClaimLink(wait));

    expect(vi.mocked(fetch).mock.calls[0]?.[1]?.body).toBe(
      JSON.stringify({
        timeZone: new Intl.DateTimeFormat().resolvedOptions().timeZone,
      })
    );
  });

  it("says that an Instance with an Owner takes no link", async () => {
    answerInTurn([{ status: 409 }]);

    expect(await settled(makeClaimLink(wait))).toMatchObject({
      failure: { reason: "has_owner" },
    });
  });
});
