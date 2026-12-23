import { Cause, Clock, DateTime, Effect, Option } from "effect";

import { holdsOperatorSecret } from "../approval/draft-approval.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { closingObjectOf } from "../model-gateway/closing-object.ts";
import { ModelGateway } from "../model-gateway/model-gateway.ts";
import { isRunHeld } from "../own-work/own-work-state.ts";
import { AnswerCutOff } from "../personal-agent/answer-cut-off.ts";
import { reachedCostLimit } from "../personal-agent/owner-cost-limit-gate.ts";
import { selfStartedBudgetToday } from "../personal-agent/self-started-budget.ts";
import { Schedules } from "../schedule/schedules.ts";
import type { Schedule } from "../schedule/schedules.ts";
import { Redactor } from "../tracing/redactor.ts";
import {
  decodeHelp,
  decodeReminderCheckAnswer,
} from "./reminder-check-answer.ts";
import { reminderCheckInputOf } from "./reminder-check-input.ts";
import type { ReminderCheckInput } from "./reminder-check-input.ts";
import { reminderCheckInstructions } from "./reminder-check-instructions.ts";
import { encodeReminderCheckRequest } from "./reminder-check-request.ts";
import { ReminderChecks } from "./reminder-checks.ts";
import type {
  ClaimedReminder,
  ReminderCheckOutcome,
} from "./reminder-checks.ts";
import { saidDoneByOwner } from "./reminder-done-words.ts";

const answerOf = Effect.fnUntraced(function* answerOf(
  behavior: BehaviorConfig,
  {
    checkId,
    dueAt,
  }: { readonly checkId: string; readonly dueAt: DateTime.Utc },
  { request }: ReminderCheckInput
) {
  const gateway = yield* ModelGateway;
  const reply = yield* gateway.generate({
    task: "reminder_check",
    eventId: checkId,
    system: reminderCheckInstructions,
    messages: [{ role: "user", content: encodeReminderCheckRequest(request) }],
    stepLimit: 1,
    deadlineAtMillis: Math.min(
      (yield* Clock.currentTimeMillis) + behavior.turnTimeLimitMillis,
      DateTime.toEpochMillis(dueAt)
    ),
  });
  return reply.reachedOutputLimit ? yield* new AnswerCutOff() : reply.text;
});

const outcomeOfAnswer = Effect.fnUntraced(function* outcomeOfAnswer(
  input: ReminderCheckInput,
  text: string
): Effect.fn.Return<ReminderCheckOutcome, unknown, Redactor> {
  const redactor = yield* Redactor;
  const answer = yield* decodeReminderCheckAnswer(closingObjectOf(text));
  const done = yield* saidDoneByOwner(input, answer.done);
  if (Option.isSome(done)) {
    return { result: "done", done: done.value };
  }
  return decodeHelp(answer.help).pipe(
    Option.map((help) => help.trim().replaceAll(/\s+/gu, " ")),
    Option.filter((help) => !holdsOperatorSecret(redactor, help)),
    Option.match({
      onNone: (): ReminderCheckOutcome => ({ result: "nothing" }),
      onSome: (help): ReminderCheckOutcome => ({ result: "help", help }),
    })
  );
});

const hasNothingToRead = ({ messages, request }: ReminderCheckInput) =>
  messages.size === 0 &&
  request.notes.length === 0 &&
  request.profileFacts.length === 0;

const isAsClaimed = (
  { state, changedAt }: Schedule,
  claimed: ClaimedReminder
) => state === "active" && DateTime.formatIso(changedAt) === claimed.changedAt;

const outcomeOf = Effect.fnUntraced(function* outcomeOf(
  behavior: BehaviorConfig,
  claimed: ClaimedReminder
): Effect.fn.Return<
  ReminderCheckOutcome,
  unknown,
  | Effect.Services<ReturnType<typeof answerOf>>
  | Effect.Services<ReturnType<typeof isRunHeld>>
  | Effect.Services<ReturnType<typeof reachedCostLimit>>
  | Effect.Services<ReturnType<typeof reminderCheckInputOf>>
  | Effect.Services<ReturnType<typeof selfStartedBudgetToday>>
  | Schedules
> {
  const schedules = yield* Schedules;
  const reminder = Option.getOrUndefined(
    yield* schedules.byId(claimed.scheduleId)
  );
  if (
    reminder === undefined ||
    !isAsClaimed(reminder, claimed) ||
    reminder.action._tag !== "SendText"
  ) {
    return { result: "nothing" };
  }
  if (yield* isRunHeld("billy")) {
    return { result: "nothing" };
  }
  if ((yield* reachedCostLimit(behavior)) !== undefined) {
    return { result: "cost_limit" };
  }
  if ((yield* selfStartedBudgetToday(behavior)).isReached) {
    return { result: "cost_budget" };
  }
  const input = yield* reminderCheckInputOf(
    behavior,
    reminder,
    reminder.action.text
  );
  if (hasNothingToRead(input)) {
    return { result: "nothing" };
  }
  const answer = yield* answerOf(
    behavior,
    { checkId: claimed.checkId, dueAt: reminder.nextDueAt },
    input
  );
  return yield* outcomeOfAnswer(input, answer);
});

const failureNameOf = (cause: Cause.Cause<unknown>) =>
  Option.match(Cause.findErrorOption(cause), {
    onNone: () => "unexpected",
    onSome: (error) =>
      typeof error === "object" && error !== null && "_tag" in error
        ? String(error._tag)
        : "unknown",
  });

const withoutFailing = <A, E, R>(
  work: Effect.Effect<A, E, R>,
  orElse: NoInfer<A>
): Effect.Effect<A, never, R> =>
  work.pipe(
    Effect.catchCause((cause) =>
      Effect.logWarning("A Reminder check failed", {
        failure: failureNameOf(cause),
      }).pipe(Effect.as(orElse))
    )
  );

const runReminderCheck = Effect.fnUntraced(function* runReminderCheck(
  behavior: BehaviorConfig,
  claimed: ClaimedReminder
) {
  const checks = yield* ReminderChecks;
  const outcome = yield* withoutFailing(outcomeOf(behavior, claimed), {
    result: "failed",
  });
  yield* withoutFailing(
    checks.recordOutcome(claimed.checkId, outcome),
    undefined
  );
});

const claimDue = (behavior: BehaviorConfig) =>
  withoutFailing(
    ReminderChecks.pipe(
      Effect.flatMap((checks) =>
        checks.claimDue(behavior.reminderCheckLeadMillis)
      )
    ),
    []
  );

const runReminderChecks = (
  behavior: BehaviorConfig,
  claimed: readonly ClaimedReminder[]
) =>
  Effect.forEach(claimed, (reminder) => runReminderCheck(behavior, reminder), {
    discard: true,
  });

export const startDueReminderChecks = Effect.fnUntraced(
  function* startDueReminderChecks(
    behavior: BehaviorConfig,
    startInBackground: (checks: ReturnType<typeof runReminderChecks>) => void
  ) {
    const claimed = yield* claimDue(behavior);
    if (claimed.length > 0) {
      startInBackground(runReminderChecks(behavior, claimed));
    }
  }
);
