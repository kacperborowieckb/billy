import { eq } from "drizzle-orm";
import { Context, Effect, Layer } from "effect";

import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { pairingButtonRequests } from "./pairing-schema.ts";

const makePairingButtons = Effect.gen(function* makePairingButtons() {
  const { database } = yield* AgentStorage;

  const request = (eventId: string) =>
    database
      .insert(pairingButtonRequests)
      .values({ eventId })
      .onConflictDoNothing();

  const takeRequest = (eventId: string) =>
    database
      .delete(pairingButtonRequests)
      .where(eq(pairingButtonRequests.eventId, eventId))
      .returning({ eventId: pairingButtonRequests.eventId })
      .pipe(Effect.map((rows) => rows.length > 0));

  return { request, takeRequest };
});

export class PairingButtons extends Context.Service<
  PairingButtons,
  Effect.Success<typeof makePairingButtons>
>()("PairingButtons") {
  static readonly layer = Layer.effect(PairingButtons, makePairingButtons);
}
