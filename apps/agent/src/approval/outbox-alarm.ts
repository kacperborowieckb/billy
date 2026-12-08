import { inArray } from "drizzle-orm";
import { DateTime, Effect, Option } from "effect";

import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { earliestOf } from "../schedule/outcome-alarm-queries.ts";
import { outboxSends } from "./outbox-schema.ts";

export const lostSendWaitMillis = 2 * 60 * 1000;

type Database = AgentStorage["Service"]["database"];

const dueAtOf = ({
  state,
  sendAt,
  claimedAt,
}: {
  readonly state: string;
  readonly sendAt: string;
  readonly claimedAt: string | null;
}) =>
  DateTime.make(state === "waiting" ? sendAt : (claimedAt ?? sendAt)).pipe(
    Option.map((instant) =>
      state === "waiting"
        ? instant
        : DateTime.add(instant, { milliseconds: lostSendWaitMillis })
    )
  );

export const outboxAlarmAt = Effect.fnUntraced(function* outboxAlarmAt(
  database: Database
) {
  const rows = yield* database
    .select({
      state: outboxSends.state,
      sendAt: outboxSends.sendAt,
      claimedAt: outboxSends.claimedAt,
    })
    .from(outboxSends)
    .where(inArray(outboxSends.state, ["waiting", "sending"]));
  return earliestOf(rows.map(dueAtOf));
});
