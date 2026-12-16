import type { TrustLevel } from "../notes/note.ts";
import type { HelpCalendarEvent } from "./help-calendar-event.ts";
import type { goalHelps } from "./quiet-look-schema.ts";
import type {
  GoalHelpAnswer,
  GoalHelpKind,
  GoalHelpOutcome,
} from "./quiet-look-values.ts";

export interface NewGoalHelp {
  readonly goalPlanId: string;
  readonly lookEventId: string;
  readonly kind: GoalHelpKind;
  readonly text: string;
  readonly result?: string;
  readonly calendarEvent?: HelpCalendarEvent;
  readonly triggerId?: string;
  readonly trustLevel: TrustLevel;
  readonly sourceIds: readonly string[];
  readonly urgent: boolean;
}

export interface GoalHelp extends NewGoalHelp {
  readonly helpId: string;
  readonly createdAt: string;
  readonly messageEventId?: string;
  readonly toldAt?: string;
  readonly answer?: GoalHelpAnswer;
  readonly answerEventId?: string;
  readonly outcome?: GoalHelpOutcome;
  readonly settledAt?: string;
}

export const goalHelpOfRow = ({
  result,
  calendarEvent,
  triggerId,
  messageEventId,
  toldAt,
  answer,
  answerEventId,
  outcome,
  settledAt,
  ...row
}: typeof goalHelps.$inferSelect): GoalHelp => ({
  ...row,
  ...(result === null ? {} : { result }),
  ...(calendarEvent === null ? {} : { calendarEvent }),
  ...(triggerId === null ? {} : { triggerId }),
  ...(messageEventId === null ? {} : { messageEventId }),
  ...(toldAt === null ? {} : { toldAt }),
  ...(answer === null ? {} : { answer }),
  ...(answerEventId === null ? {} : { answerEventId }),
  ...(outcome === null ? {} : { outcome }),
  ...(settledAt === null ? {} : { settledAt }),
});

export const isOwnMessage = ({ kind, messageEventId, lookEventId }: GoalHelp) =>
  kind !== "plan_paused" && messageEventId === lookEventId;

export const asksOwner = ({ kind }: Pick<GoalHelp, "kind">) =>
  kind === "question" || kind === "web_search" || kind === "watch";

export const isShownAsEarlierHelp = ({ kind }: Pick<GoalHelp, "kind">) =>
  kind === "result" || kind === "question" || kind === "watch";

export const waitsForOwner = ({ kind, outcome }: GoalHelp) =>
  kind !== "plan_paused" && outcome === undefined;
