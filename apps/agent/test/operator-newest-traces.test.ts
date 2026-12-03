import { env } from "cloudflare:test";
import { Schema } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ListNewestTracesResponseSchema } from "../src/edge/operator-contract.ts";
import { fakeTelegram, resetFakes } from "./fakes.ts";
import {
  addOwner,
  sendToEdge,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";

const ownerText = "my private words about the garden";

const newestRequest = (
  query: Record<string, string>,
  token: string | null = env.OPERATOR_TOKEN
) =>
  sendToEdge(
    new Request(
      `https://agent.test/operator/traces/newest?${new URLSearchParams(query)}`,
      { headers: token === null ? {} : { Authorization: `Bearer ${token}` } }
    )
  );

const newestOf = async (query: Record<string, string>) => {
  const response = await newestRequest(query);
  expect(response.status).toBe(200);
  return Schema.decodeUnknownSync(ListNewestTracesResponseSchema)(
    await response.json()
  );
};

const oneTurn = async (telegramUserId: number, turn: number) => {
  await telegramWebhook(
    textUpdate({ fromUserId: telegramUserId, text: ownerText })
  );
  await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(turn), {
    timeout: 10_000,
  });
};

const sendTurns = async (
  telegramUserId: number,
  turn: number,
  turns: number
) => {
  if (turn > turns) {
    return;
  }
  await oneTurn(telegramUserId, turn);
  await sendTurns(telegramUserId, turn + 1, turns);
};

const ownerWithTurns = async (telegramUserId: number, turns: number) => {
  const ownerId = await addOwner(telegramUserId);
  await sendTurns(telegramUserId, 1, turns);
  return ownerId;
};

beforeEach(() => {
  resetFakes();
});

describe("the newest Traces route", () => {
  it("gives the newest n Traces, newest last, with no text of the Owner", async () => {
    const ownerId = await ownerWithTurns(910_201, 3);

    const all = await newestOf({ ownerId, last: "10" });
    const newest = await newestOf({ ownerId, last: "2" });

    expect(all.traces).toHaveLength(3);
    expect(newest.traces.map(({ sequence }) => sequence)).toEqual(
      all.traces.slice(1).map(({ sequence }) => sequence)
    );
    expect(newest.traces[1]?.sequence).toBeGreaterThan(
      newest.traces[0]?.sequence ?? 0
    );
    expect(JSON.stringify(all)).not.toContain("garden");
  });

  it("gives the Traces recorded at the time or later", async () => {
    const ownerId = await ownerWithTurns(910_202, 2);

    const since = await newestOf({ ownerId, since: "2000-01-01" });
    const later = await newestOf({ ownerId, since: "2999-01-01" });

    expect(since.traces).toHaveLength(2);
    expect(since.truncated).toBe(false);
    expect(later.traces).toEqual([]);
  });

  it("answers 401 without the Operator token, 400 for a bad query, and 404 for an unknown Owner", async () => {
    const ownerId = await ownerWithTurns(910_203, 1);

    const statuses = await Promise.all([
      newestRequest({ ownerId, last: "1" }, null),
      newestRequest({ ownerId }),
      newestRequest({ ownerId, last: "0" }),
      newestRequest({ ownerId, since: "soon" }),
      newestRequest({ ownerId: "nobody", last: "1" }),
    ]).then((responses) => responses.map(({ status }) => status));

    expect(statuses).toEqual([401, 400, 400, 400, 404]);
  });
});
