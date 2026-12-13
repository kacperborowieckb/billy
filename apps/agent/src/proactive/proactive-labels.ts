import { and, asc, eq, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { Array as Arr, DateTime, Effect } from "effect";

import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { inboxEvents } from "../personal-agent/storage-schema.ts";
import type {
  OutcomeLabel,
  ProactiveMessageKind,
  ProactiveOutcome,
} from "../personal-agent/storage-values.ts";
import { proactiveMessages } from "./proactive-schema.ts";

export interface WindowEnd {
  readonly windowEndsAt: string;
  readonly eventId: string;
}

export interface WindowEndRange {
  readonly after: WindowEnd;
  readonly through: WindowEnd | undefined;
}

export interface UnlabelledMessage extends WindowEnd {
  readonly sentAt: string;
  readonly outcome: ProactiveOutcome;
  readonly scheduleId: string | null;
}

interface LabelledMessage {
  readonly eventId: string;
  readonly label: OutcomeLabel;
  readonly kind: ProactiveMessageKind | undefined;
}

const positionOf = sql`(${proactiveMessages.windowEndsAt}, ${proactiveMessages.eventId})`;

export const makeProactiveLabels = (
  database: AgentStorage["Service"]["database"]
) => {
  const unlabelledWithEndedWindow = Effect.fnUntraced(
    function* unlabelledWithEndedWindow({ after, through }: WindowEndRange) {
      const now = DateTime.formatIso(yield* DateTime.now);
      const ended = yield* database
        .select({
          eventId: proactiveMessages.eventId,
          windowEndsAt: proactiveMessages.windowEndsAt,
          sentAt: proactiveMessages.sentAt,
          outcome: proactiveMessages.outcome,
          scheduleId: inboxEvents.scheduleId,
        })
        .from(proactiveMessages)
        .leftJoin(
          inboxEvents,
          eq(inboxEvents.eventId, proactiveMessages.eventId)
        )
        .where(
          and(
            isNotNull(proactiveMessages.sentAt),
            isNull(proactiveMessages.outcomeLabel),
            lt(proactiveMessages.windowEndsAt, now),
            sql`${positionOf} > (${after.windowEndsAt}, ${after.eventId})`,
            through === undefined
              ? undefined
              : sql`${positionOf} <= (${through.windowEndsAt}, ${through.eventId})`
          )
        )
        .orderBy(
          asc(proactiveMessages.windowEndsAt),
          asc(proactiveMessages.eventId)
        );
      return Arr.takeWhile(ended, ({ outcome }) => outcome !== null).flatMap(
        ({ outcome, sentAt, windowEndsAt, ...message }): UnlabelledMessage[] =>
          outcome === null || sentAt === null || windowEndsAt === null
            ? []
            : [{ ...message, outcome, sentAt, windowEndsAt }]
      );
    }
  );

  const recordLabel = ({ eventId, label, kind }: LabelledMessage) =>
    database
      .update(proactiveMessages)
      .set({ outcomeLabel: label, kind: kind ?? null })
      .where(
        and(
          eq(proactiveMessages.eventId, eventId),
          isNull(proactiveMessages.outcomeLabel)
        )
      )
      .pipe(Effect.asVoid);

  return { unlabelledWithEndedWindow, recordLabel };
};
