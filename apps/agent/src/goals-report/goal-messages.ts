import { and, eq, gte, isNotNull, lt, ne } from "drizzle-orm";
import { DateTime, Effect } from "effect";

import { Journal } from "../journal/journal.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { inboxEvents } from "../personal-agent/storage-schema.ts";
import type { OutcomeLabel } from "../personal-agent/storage-values.ts";
import { kindOfFiredSchedule } from "../proactive/kind-of-fired-schedule.ts";
import { proactiveMessages } from "../proactive/proactive-schema.ts";
import { goalHelps } from "../quiet-look/quiet-look-schema.ts";
import { everyBriefScheduleIdOf } from "../schedule/brief.ts";
import type {
  BriefHelpCounts,
  GoalMessageCounts,
} from "./goals-report-schema.ts";
import type { ReportPeriod } from "./report-period.ts";

export const goalMessagesIn = Effect.fnUntraced(function* goalMessagesIn({
  from,
  before,
}: ReportPeriod) {
  const { database } = yield* AgentStorage;
  const briefIds = yield* everyBriefScheduleIdOf({ journal: yield* Journal });
  const sent = yield* database
    .select({
      scheduleId: inboxEvents.scheduleId,
      storedKind: proactiveMessages.kind,
      label: proactiveMessages.outcomeLabel,
    })
    .from(proactiveMessages)
    .innerJoin(inboxEvents, eq(inboxEvents.eventId, proactiveMessages.eventId))
    .where(
      and(
        gte(proactiveMessages.sentAt, DateTime.formatIso(from)),
        lt(proactiveMessages.sentAt, DateTime.formatIso(before))
      )
    );
  const labels: (OutcomeLabel | null)[] = [];
  for (const { scheduleId, storedKind, label } of sent) {
    const kind =
      storedKind ?? (yield* kindOfFiredSchedule(scheduleId, briefIds));
    if (kind === "goal") {
      labels.push(label);
    }
  }
  const countOf = (wanted: OutcomeLabel | null) =>
    labels.filter((label) => label === wanted).length;
  const useful = countOf("useful");
  const notLabelled = countOf(null);
  const labelled = labels.length - notLabelled;
  return {
    sent: labels.length,
    useful,
    notUseful: countOf("not_useful"),
    unclear: countOf("unclear"),
    notLabelled,
    usefulPercent:
      labelled === 0 ? null : Math.round((useful / labelled) * 1000) / 10,
  } satisfies GoalMessageCounts;
});

export const helpInBriefsIn = Effect.fnUntraced(function* helpInBriefsIn({
  from,
  before,
}: ReportPeriod) {
  const { database } = yield* AgentStorage;
  const helps = yield* database
    .select({
      kind: goalHelps.kind,
      answer: goalHelps.answer,
      messageEventId: goalHelps.messageEventId,
    })
    .from(goalHelps)
    .where(
      and(
        isNotNull(goalHelps.messageEventId),
        ne(goalHelps.messageEventId, goalHelps.lookEventId),
        ne(goalHelps.kind, "plan_paused"),
        gte(goalHelps.toldAt, DateTime.formatIso(from)),
        lt(goalHelps.toldAt, DateTime.formatIso(before))
      )
    );
  const countWhere = (matches: (help: (typeof helps)[number]) => boolean) =>
    helps.filter(matches).length;
  return {
    briefs: new Set(helps.map(({ messageEventId }) => messageEventId)).size,
    results: countWhere(({ kind }) => kind === "result"),
    questions: countWhere(({ kind }) => kind === "question"),
    webSearchQuestions: countWhere(({ kind }) => kind === "web_search"),
    suggestedWatches: countWhere(({ kind }) => kind === "watch"),
    accepted: countWhere(
      ({ answer }) => answer === "shown" || answer === "yes"
    ),
    declined: countWhere(
      ({ answer }) => answer === "not_now" || answer === "no"
    ),
    notAnswered: countWhere(({ answer }) => answer === null),
  } satisfies BriefHelpCounts;
});
