import { and, eq, ne } from "drizzle-orm";
import { Effect } from "effect";

import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { schedules } from "../personal-agent/storage-schema.ts";
import { actionColumnOfTag } from "../schedule/schedule-action.ts";
import { triggers } from "../trigger/trigger-schema.ts";
import type { BackgroundJob } from "./background-job-row.ts";

export const hasLiveSubject = Effect.fnUntraced(function* hasLiveSubject(
  database: AgentStorage["Service"]["database"],
  { origin, subjectId }: Pick<BackgroundJob, "origin" | "subjectId">
) {
  if (subjectId === null) {
    return true;
  }
  if (origin === "schedule") {
    const rows = yield* database
      .select({ id: schedules.scheduleId })
      .from(schedules)
      .where(
        and(
          eq(schedules.scheduleId, subjectId),
          ne(schedules.state, "cancelled"),
          eq(schedules.action, actionColumnOfTag("RunPrompt")),
          eq(schedules.promptOrigin, "owner_asked")
        )
      );
    return rows.length > 0;
  }
  if (origin === "trigger") {
    const rows = yield* database
      .select({ id: triggers.triggerId })
      .from(triggers)
      .where(
        and(eq(triggers.triggerId, subjectId), ne(triggers.state, "stopped"))
      );
    return rows.length > 0;
  }
  return true;
});
