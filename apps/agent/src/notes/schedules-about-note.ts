import { and, eq, inArray, or } from "drizzle-orm";
import { Effect } from "effect";

import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { schedules } from "../personal-agent/storage-schema.ts";
import { scheduleOpenLoops } from "../schedule/schedule-open-loops-schema.ts";

export const hasActiveScheduleAbout = Effect.fnUntraced(
  function* hasActiveScheduleAbout(noteId: string) {
    const { database } = yield* AgentStorage;
    const waiting = yield* database
      .select({ scheduleId: schedules.scheduleId })
      .from(schedules)
      .where(
        and(
          eq(schedules.state, "active"),
          or(
            eq(schedules.noteId, noteId),
            inArray(
              schedules.scheduleId,
              database
                .select({ scheduleId: scheduleOpenLoops.scheduleId })
                .from(scheduleOpenLoops)
                .where(eq(scheduleOpenLoops.noteId, noteId))
            )
          )
        )
      )
      .limit(1);
    return waiting.length > 0;
  }
);
