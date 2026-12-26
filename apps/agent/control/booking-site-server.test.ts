import { once } from "node:events";
import { request } from "node:http";
import { text } from "node:stream/consumers";

import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { deskAt } from "../browser-trial/booking-site/booking-desk.ts";
import { startBookingSite } from "./booking-site-server.ts";

const sendMessage = (port: number) =>
  Effect.promise(async () => {
    const sent = request({
      host: "127.0.0.1",
      port,
      method: "POST",
      path: "/message",
      headers: { Host: "booking.test" },
    });
    sent.end("name=Jan&email=jan%40guest.test&message=Hello");
    try {
      const [response] = await once(sent, "response");
      return await text(response);
    } catch {
      return "no answer";
    }
  });

describe("the local booking site", () => {
  it("gives its record at the desk, also when it drops the connection", async () => {
    const { confirmed, dropped, record } = await Effect.runPromise(
      Effect.gen(function* useSite() {
        const { port, deskUrl } = yield* startBookingSite();
        const desk = deskAt(deskUrl);
        const first = yield* sendMessage(port);
        yield* desk.turnOn("connection_drops");
        const second = yield* sendMessage(port);
        return {
          confirmed: first,
          dropped: second,
          record: yield* desk.record,
        };
      }).pipe(Effect.scoped)
    );

    expect(confirmed).toContain("Message number: OAK-1001");
    expect(dropped).toBe("no answer");
    expect(record.requests).toHaveLength(2);
    expect(
      record.forms.map(({ outcome, values }) => [outcome, values["message"]])
    ).toStrictEqual([
      ["accepted", "Hello"],
      ["accepted", "Hello"],
    ]);
  });
});
