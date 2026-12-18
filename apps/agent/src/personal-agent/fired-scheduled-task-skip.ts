import type { ModelMessage } from "ai";
import { Clock, Effect } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { CostLimitWindow } from "../cost-limit/cost-limit-setting.ts";
import type { WindowStatus } from "../cost-limit/cost-limit-status.ts";
import { costLimitSkippedScheduledTaskText } from "../cost-limit/cost-limit-text.ts";
import { Journal } from "../journal/journal.ts";
import type { OwnerId } from "../owner-id.ts";
import type { RunPrompt } from "../schedule/schedule-action.ts";
import { Schedules } from "../schedule/schedules.ts";
import type { skipMetricResults } from "../tracing/operator-metrics.ts";
import { Redactor } from "../tracing/redactor.ts";
import { failOutsideModelTurn, recordOutcome, send } from "./delivery.ts";
import { scheduledTaskInputMessage } from "./event-message.ts";
import { nameOfPrompt } from "./fired-scheduled-task-name.ts";
import { Inbox } from "./inbox.ts";
import type { ScheduleFiredEvent } from "./inbox.ts";
import { recordCostLimitReached } from "./owner-cost-limit-gate.ts";
import { scheduledTaskCostSpentTodayUsd } from "./scheduled-task-budget.ts";
import { replied } from "./stored-turn.ts";
import { sendFailureOf } from "./turn-failure.ts";
import type { TurnSession } from "./turn-session.ts";

const scheduledTaskSkipText = (redactedPrompt: string) =>
  `Your Scheduled Task "${nameOfPrompt(redactedPrompt)}" was skipped because of the daily limit for Scheduled Tasks.`;

interface SkipNotice {
  readonly input: ModelMessage;
  readonly text: string;
}

const skipNoticeOf = Effect.fnUntraced(function* skipNoticeOf(
  prompt: string,
  ownerCostLimit?: CostLimitWindow
) {
  const redactor = yield* Redactor;
  const redactedPrompt = redactor.redact(prompt);
  return {
    input: redactor.redactMessage(scheduledTaskInputMessage(prompt)),
    text:
      ownerCostLimit === undefined
        ? scheduledTaskSkipText(redactedPrompt)
        : costLimitSkippedScheduledTaskText(
            ownerCostLimit,
            nameOfPrompt(redactedPrompt)
          ),
  } satisfies SkipNotice;
});

const finishSkippedScheduledTask = Effect.fnUntraced(
  function* finishSkippedScheduledTask(
    event: ScheduleFiredEvent,
    session: TurnSession,
    { input, text }: SkipNotice
  ) {
    const inbox = yield* Inbox;
    const schedules = yield* Schedules;

    yield* schedules.complete(event.scheduleId, event.dueAt, event.eventId);
    const delivery = yield* send(event, text);
    if (delivery._tag === "Failed") {
      yield* failOutsideModelTurn(
        event,
        "scheduled_task",
        sendFailureOf(delivery)
      );
      return;
    }
    yield* session.commit({
      eventId: event.eventId,
      inputs: [input],
      steps: [],
      ending: replied(text),
      trustLevel: "owner",
      ownTrustLevel: "owner",
    });
    yield* inbox.markDone([event]);
  }
);

interface SkipRecord {
  readonly ownerId: OwnerId;
  readonly event: ScheduleFiredEvent;
  readonly text: string;
  readonly dailyCostBudgetUsd?: number;
  readonly costSpentUsd?: number;
  readonly result: (typeof skipMetricResults)[number];
  readonly latencyMillis: number;
}

const recordSkip = Effect.fnUntraced(function* recordSkip({
  ownerId,
  event,
  text,
  latencyMillis,
  result,
  ...budget
}: SkipRecord) {
  yield* recordOutcome({
    trace: {
      eventId: event.eventId,
      task: "scheduled_task_skip",
      result: "scheduled_task_skipped",
      scheduleId: event.scheduleId,
      dueAt: event.dueAt,
      ...budget,
      text,
    },
    metric: {
      kind: "scheduled_task_skipped",
      ownerId,
      eventId: event.eventId,
      result,
      latencyMillis,
    },
  });
});

interface ScheduledTaskSkip {
  readonly ownerCostLimitWindow?: CostLimitWindow;
  readonly ownerId: OwnerId;
  readonly event: ScheduleFiredEvent;
  readonly action: RunPrompt;
  readonly session: TurnSession;
  readonly dailyCostBudgetUsd: number;
  readonly costSpentUsd: number;
  readonly startedAt: number;
}

const skipScheduledTask = Effect.fnUntraced(function* skipScheduledTask({
  ownerId,
  event,
  action,
  session,
  dailyCostBudgetUsd,
  costSpentUsd,
  startedAt,
}: ScheduledTaskSkip) {
  const journal = yield* Journal;

  const notice = yield* skipNoticeOf(action.prompt);
  yield* journal.append({
    _tag: "ScheduledTaskSkipped",
    eventId: event.eventId,
    scheduleId: event.scheduleId,
    dueAt: event.dueAt,
    dailyCostBudgetUsd,
    costSpentUsd,
  });
  yield* recordSkip({
    ownerId,
    event,
    text: notice.text,
    dailyCostBudgetUsd,
    costSpentUsd,
    result: "daily_cost_budget_spent",
    latencyMillis: (yield* Clock.currentTimeMillis) - startedAt,
  });
  yield* finishSkippedScheduledTask(event, session, notice);
});

interface BudgetCheck {
  readonly ownerId: OwnerId;
  readonly behavior: BehaviorConfig;
  readonly event: ScheduleFiredEvent;
  readonly action: RunPrompt;
  readonly session: TurnSession;
  readonly startedAt: number;
}

export const skipOverBudget = Effect.fnUntraced(function* skipOverBudget({
  ownerId,
  behavior,
  event,
  action,
  session,
  startedAt,
}: BudgetCheck) {
  const costSpentUsd = yield* scheduledTaskCostSpentTodayUsd(behavior);
  if (costSpentUsd < behavior.scheduledTaskDailyCostBudgetUsd) {
    return "Proceed" as const;
  }
  yield* skipScheduledTask({
    ownerId,
    event,
    action,
    session,
    dailyCostBudgetUsd: behavior.scheduledTaskDailyCostBudgetUsd,
    costSpentUsd,
    startedAt,
  });
  return "Stopped" as const;
});

interface SkippedRun {
  readonly ownerId: OwnerId;
  readonly event: ScheduleFiredEvent;
  readonly action: RunPrompt;
  readonly session: TurnSession;
}

export const resumeSkippedScheduledTask = Effect.fnUntraced(
  function* resumeSkippedScheduledTask(
    { ownerId, event, action, session }: SkippedRun,
    {
      ownerCostLimitWindow,
      ...skipped
    }: Partial<
      Pick<
        ScheduledTaskSkip,
        "dailyCostBudgetUsd" | "costSpentUsd" | "ownerCostLimitWindow"
      >
    >
  ) {
    const notice = yield* skipNoticeOf(action.prompt, ownerCostLimitWindow);
    yield* recordSkip({
      ownerId,
      event,
      text: notice.text,
      latencyMillis: 0,
      result:
        ownerCostLimitWindow === undefined
          ? "daily_cost_budget_spent"
          : "owner_cost_limit",
      ...skipped,
    });
    yield* finishSkippedScheduledTask(event, session, notice);
  }
);

interface OwnerCostLimitSkip extends SkippedRun {
  readonly status: WindowStatus;
}

export const skipScheduledTaskAtOwnerCostLimit = Effect.fnUntraced(
  function* skipScheduledTaskAtOwnerCostLimit({
    ownerId,
    event,
    action,
    session,
    status,
  }: OwnerCostLimitSkip) {
    const journal = yield* Journal;

    yield* recordCostLimitReached({
      ownerId,
      eventId: event.eventId,
      status,
      turnKind: "scheduled_task",
    });
    yield* journal.append({
      _tag: "ScheduledTaskSkipped",
      eventId: event.eventId,
      scheduleId: event.scheduleId,
      dueAt: event.dueAt,
      ownerCostLimitWindow: status.window,
    });
    yield* resumeSkippedScheduledTask(
      { ownerId, event, action, session },
      { ownerCostLimitWindow: status.window }
    );
  }
);
