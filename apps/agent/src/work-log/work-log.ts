import { and, eq, gt, inArray, ne } from "drizzle-orm";
import { Context, DateTime, Effect, Layer } from "effect";
import type { Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { goalPlans } from "../goal-plan/goal-plan-schema.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { schedules } from "../personal-agent/storage-schema.ts";
import { triggers, triggerVersions } from "../trigger/trigger-schema.ts";
import { recordIdsReadIn } from "./records-read.ts";
import { workLogEntriesOf } from "./work-log-entries.ts";
import type { EntriesBefore, WorkLogRun } from "./work-log-entries.ts";
import type { WorkLogEntry } from "./work-log-entry.ts";
import { pageOfNewest } from "./work-log-text.ts";
import type { WorkLogSubject } from "./work-log-values.ts";

export interface PageReader {
  readonly behavior: Pick<BehaviorConfig, "jobNotepadMaxCharacters">;
  readonly timeZone: Option.Option<DateTime.TimeZone>;
}

const entryIdCharacters = "00000000-0000-0000-0000-000000000000".length;

const mostEntriesIn = (maxCharacters: number) =>
  Math.ceil(maxCharacters / entryIdCharacters);

const charactersOf = ({ entryId, text, findingKey }: WorkLogEntry) =>
  entryId.length + (text ?? "").length + (findingKey ?? "").length;

const entriesWithin = (
  maxCharacters: number,
  newest: readonly WorkLogEntry[]
) => {
  let characters = 0;
  return newest.filter((entry) => {
    characters += charactersOf(entry);
    return characters <= maxCharacters;
  });
};

const makeWorkLog = Effect.gen(function* makeWorkLogEffect() {
  const { database } = yield* AgentStorage;
  const { newestFirst, ...entries } = workLogEntriesOf(database);

  const activeRowsOf = ({ kind, id }: WorkLogSubject, now: string) => {
    switch (kind) {
      case "schedule": {
        return database
          .select({ id: schedules.scheduleId })
          .from(schedules)
          .where(
            and(eq(schedules.scheduleId, id), eq(schedules.state, "active"))
          );
      }
      case "goal_plan": {
        return database
          .select({ id: goalPlans.goalPlanId })
          .from(goalPlans)
          .where(
            and(eq(goalPlans.goalPlanId, id), ne(goalPlans.state, "ended"))
          );
      }
      case "trigger": {
        return database
          .select({ id: triggers.triggerId })
          .from(triggers)
          .innerJoin(
            triggerVersions,
            and(
              eq(triggerVersions.triggerId, triggers.triggerId),
              eq(triggerVersions.version, triggers.version)
            )
          )
          .where(
            and(
              eq(triggers.triggerId, id),
              inArray(triggers.state, ["active", "paused"]),
              gt(triggerVersions.endsAt, now)
            )
          );
      }
      default: {
        return kind satisfies never;
      }
    }
  };

  const isActive = Effect.fnUntraced(function* isActive(
    subject: WorkLogSubject
  ) {
    const now = DateTime.formatIso(yield* DateTime.now);
    return (yield* activeRowsOf(subject, now)).length > 0;
  });

  const pageOf = Effect.fnUntraced(function* pageOf(
    from: Omit<EntriesBefore, "limit">,
    { behavior: { jobNotepadMaxCharacters }, timeZone }: PageReader
  ) {
    return pageOfNewest(
      yield* newestFirst({
        ...from,
        limit: mostEntriesIn(jobNotepadMaxCharacters),
      }),
      {
        maxCharacters: jobNotepadMaxCharacters,
        timeZone,
        namesSubject: from.exceptEndOf === undefined,
      }
    );
  });

  const pageForRun = Effect.fnUntraced(function* pageForRun(
    { subject, runId }: WorkLogRun,
    olderThan: number | undefined,
    reader: PageReader
  ) {
    return (yield* isActive(subject))
      ? yield* pageOf(
          { subjectId: subject.id, exceptEndOf: runId, olderThan },
          reader
        )
      : pageOfNewest([], {
          maxCharacters: 0,
          timeZone: reader.timeZone,
          namesSubject: false,
        });
  });

  const newestWithin = (subjectId: string, maxCharacters: number) =>
    newestFirst({ subjectId, limit: mostEntriesIn(maxCharacters) }).pipe(
      Effect.map((newest) => entriesWithin(maxCharacters, newest))
    );

  return {
    ...entries,
    newestWithin,
    pageForOwner: pageOf,
    pageForRun,
    recordIdsReadIn: (turnEventId: string) =>
      recordIdsReadIn(database, turnEventId),
  };
});

export class WorkLog extends Context.Service<
  WorkLog,
  Effect.Success<typeof makeWorkLog>
>()("WorkLog") {
  static readonly layer = Layer.effect(WorkLog, makeWorkLog);
}
