import { Option } from "effect";
import type { DateTime } from "effect";

import { goalPlanToolName } from "../goal-plan/goal-plan-tool-name.ts";
import { captureNoteToolName } from "../notes/capture-note-tool.ts";
import { changeRoutineToolName } from "../routine/routine-tool-names.ts";
import { setScheduleToolName } from "../schedule/set-schedule-tool.ts";
import { setTimeZoneCall } from "../settings/settings-names.ts";
import { localClockOf } from "../time/local-time.ts";
import type { QuietHours } from "../time/quiet-hours.ts";
import { endOnboardingToolName } from "./end-onboarding-tool.ts";
import { onboardingQuestion } from "./onboarding-question.ts";
import { maxOnboardingQuestions } from "./onboarding-state.ts";

export interface AssumedDay {
  readonly timeZone: Option.Option<DateTime.TimeZone.Named>;
  readonly now: DateTime.Utc;
  readonly quietHours: QuietHours;
  readonly briefTime: Option.Option<string>;
}

interface OnboardingSectionParts extends AssumedDay {
  readonly questionsAsked: number;
}

const dayLines = ({ timeZone, now, quietHours, briefTime }: AssumedDay) =>
  Option.match(timeZone, {
    onNone: () => [
      `No time zone is known. Set up now what needs no time, and keep the rest with ${captureNoteToolName}. End the reply with one short question for their city, and do not call ${endOnboardingToolName} yet. When a message gives the city, call ${setTimeZoneCall} and set up the rest.`,
    ],
    onSome: (zone) => [
      `These defaults apply. The reply must tell every one of them in one short sentence, the clock time included, and say that the Owner can correct any of it: it is ${localClockOf(now, zone)} for them now, you stay quiet from ${quietHours.start} to ${quietHours.end}${Option.match(
        briefTime,
        {
          onNone: () => "",
          onSome: (time) => `, and a short morning summary comes at ${time}`,
        }
      )}.`,
    ],
  });

const setUpLine = [
  "When the message tells you goals, habits, or things to remember, also as a part of other text, set up all of them in this Turn, before you reply:",
  `each goal to reach with ${goalPlanToolName} (op start),`,
  `each repeated habit with ${changeRoutineToolName} (op set_up), where a number of times a week becomes that many named weekdays, such as Monday, Wednesday, and Friday for three times,`,
  `and each thing to remember with ${setScheduleToolName} (SendText) and no Note.`,
  "A new Owner starts with no goals, Routines, or Reminders, so list none first. Do not set up again what this chat already set up. Make all these calls at once, in one step.",
  "Never ask for a detail: when the Owner gave no day or time, pick one that fits a normal day, outside the quiet time.",
  "A thing to remember with no time gets a Reminder on the next morning that fits it.",
  "Set up only what the Owner named.",
].join(" ");

const replyLine =
  "The reply is one short chat message, not a list or a report: name each thing with the days and time that you set, in the words of the Owner. Say nothing about buttons, voices, or services to connect, because code sends those after your reply.";

const askAgainLine = `When the message is a task or a question for you and holds nothing to set up, do that first. Then end the same reply with the opening question one more time, in short words and in the language of the Owner, and do not call ${endOnboardingToolName}. That is the last time that anybody asks it.`;

const lastAnswerLine =
  "The question was asked two times, so never ask it again. When the message is something else, only answer that.";

export const onboardingSection = ({
  questionsAsked,
  ...day
}: OnboardingSectionParts) =>
  [
    `Onboarding: this is the first chat with a new Owner. Code asked them: "${onboardingQuestion}"`,
    setUpLine,
    replyLine,
    ...dayLines(day),
    `When everything is set up, or when the Owner does not want this, such as "skip" or "later", call ${endOnboardingToolName} before your reply. After a skip, tell the defaults and ask nothing.`,
    questionsAsked < maxOnboardingQuestions ? askAgainLine : lastAnswerLine,
  ].join("\n");
