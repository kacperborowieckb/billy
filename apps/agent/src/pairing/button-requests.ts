import { eq } from "drizzle-orm";
import { Effect } from "effect";

import { AgentStorage } from "../personal-agent/agent-storage.ts";
import type {
  devicesButtonRequests,
  pairingButtonRequests,
} from "./pairing-schema.ts";

type ButtonRequestTable =
  | typeof pairingButtonRequests
  | typeof devicesButtonRequests;

export const makeButtonRequests = (table: ButtonRequestTable) =>
  Effect.gen(function* makeButtonRequestStore() {
    const { database } = yield* AgentStorage;

    const request = (eventId: string) =>
      database.insert(table).values({ eventId }).onConflictDoNothing();

    const takeRequest = (eventId: string) =>
      database
        .delete(table)
        .where(eq(table.eventId, eventId))
        .returning({ eventId: table.eventId })
        .pipe(Effect.map((rows) => rows.length > 0));

    return { request, takeRequest };
  });

export type ButtonRequests = Effect.Success<
  ReturnType<typeof makeButtonRequests>
>;
