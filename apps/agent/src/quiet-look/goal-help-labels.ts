import { and, asc, eq, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { DateTime, Effect } from "effect";

import type { SelfStartedKind } from "../goal-lesson/goal-lesson-values.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import type { OutcomeLabel } from "../personal-agent/storage-values.ts";
import { proactiveMessages } from "../proactive/proactive-schema.ts";
import { goalHelpOfRow } from "./goal-help.ts";
import type { GoalHelp } from "./goal-help.ts";
import { goalHelps } from "./quiet-look-schema.ts";

export interface HelpWindowEnd {
  readonly windowEndsAt: string;
  readonly helpId: string;
}

export interface HelpWindowRange {
  readonly after: HelpWindowEnd;
  readonly through: HelpWindowEnd | undefined;
}

export interface HelpToLabel extends GoalHelp {
  readonly selfStartedKind: SelfStartedKind;
  readonly sentAt: string;
  readonly windowEndsAt: string;
}

const positionOf = sql`(${proactiveMessages.windowEndsAt}, ${goalHelps.helpId})`;

export const makeGoalHelpLabels = (
  database: AgentStorage["Service"]["database"]
) => {
  const unlabelledWithEndedWindow = Effect.fnUntraced(
    function* unlabelledWithEndedWindow({ after, through }: HelpWindowRange) {
      const rows = yield* database
        .select({
          help: goalHelps,
          sentAt: proactiveMessages.sentAt,
          windowEndsAt: proactiveMessages.windowEndsAt,
        })
        .from(goalHelps)
        .innerJoin(
          proactiveMessages,
          eq(proactiveMessages.eventId, goalHelps.messageEventId)
        )
        .where(
          and(
            isNotNull(goalHelps.selfStartedKind),
            isNotNull(goalHelps.toldAt),
            isNull(goalHelps.label),
            lt(
              proactiveMessages.windowEndsAt,
              DateTime.formatIso(yield* DateTime.now)
            ),
            sql`${positionOf} > (${after.windowEndsAt}, ${after.helpId})`,
            through === undefined
              ? undefined
              : sql`${positionOf} <= (${through.windowEndsAt}, ${through.helpId})`
          )
        )
        .orderBy(asc(proactiveMessages.windowEndsAt), asc(goalHelps.helpId));
      return rows.flatMap(
        ({ help: row, sentAt, windowEndsAt }): HelpToLabel[] => {
          const help = goalHelpOfRow(row);
          return help.selfStartedKind === undefined ||
            sentAt === null ||
            windowEndsAt === null
            ? []
            : [
                {
                  ...help,
                  selfStartedKind: help.selfStartedKind,
                  sentAt,
                  windowEndsAt,
                },
              ];
        }
      );
    }
  );

  const recordLabel = Effect.fnUntraced(function* recordLabel(
    helpId: string,
    label: OutcomeLabel
  ) {
    yield* database
      .update(goalHelps)
      .set({ label, labelledAt: DateTime.formatIso(yield* DateTime.now) })
      .where(and(eq(goalHelps.helpId, helpId), isNull(goalHelps.label)));
  });

  return { unlabelledWithEndedWindow, recordLabel };
};
