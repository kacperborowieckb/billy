import { startBackgroundJobToolName } from "../background-job/start-background-job-tool-name.ts";
import type { JournalEntry } from "../journal/journal.ts";
import { wakeReasonOfFold } from "../personal-agent/wake-reason-of-run.ts";
import type { StoredTurnTrace, TurnTrace } from "../tracing/turn-trace.ts";
import { wakeReasonText } from "../wake-reason/wake-reason-text.ts";
import type { LabRun, OpenedLabRun } from "./lab-run-schema.ts";
import type { LabOutcome } from "./lab-values.ts";

interface RunEnd {
  readonly outcome: LabOutcome;
  readonly reason: string | null;
}

type ModelTrace = Extract<TurnTrace, { readonly steps: unknown }>;

export const failureReasonIn = (entries: readonly JournalEntry[]) =>
  entries.flatMap(({ record }) =>
    record._tag === "TurnFailed" || record._tag === "ReplyFailed"
      ? [record.reason]
      : []
  )[0];

const supersededReason = (newEventCount: number) =>
  newEventCount === 0
    ? "The work started again before this answer went out."
    : `New messages came before this answer went out (${newEventCount}), so the work started again with all of them.`;

const calledToolNamesOf = ({ steps }: ModelTrace) =>
  steps.flatMap(({ toolCalls }) => toolCalls.map(({ name }) => name));

const silentReasonOf = (trace: ModelTrace) =>
  calledToolNamesOf(trace).includes(startBackgroundJobToolName)
    ? "A Background Job took the work, so this run sent no text."
    : "The model chose to send nothing.";

const answeredEndOf = (trace: ModelTrace): RunEnd => {
  switch (trace.outcome?.kind) {
    case "silent": {
      return { outcome: "silent", reason: silentReasonOf(trace) };
    }
    case "reaction": {
      return {
        outcome: "reacted",
        reason: `The model reacted with ${trace.outcome.emoji ?? "an emoji"}.`,
      };
    }
    case "reply": {
      return { outcome: "replied", reason: null };
    }
    default: {
      return { outcome: "done", reason: null };
    }
  }
};

const modelEndOf = (
  trace: ModelTrace,
  entries: readonly JournalEntry[]
): RunEnd => {
  if (trace.restart !== undefined) {
    return {
      outcome: "superseded",
      reason: supersededReason(trace.restart.newEventIds.length),
    };
  }
  if (trace.error !== null) {
    return { outcome: "failed", reason: trace.error };
  }
  const failure = failureReasonIn(entries);
  return failure === undefined
    ? answeredEndOf(trace)
    : { outcome: "failed", reason: failure };
};

const failedWhen = (failure: string | null): RunEnd => ({
  outcome: failure === null ? "done" : "failed",
  reason: failure,
});

const runEndOf = (
  trace: TurnTrace,
  entries: readonly JournalEntry[]
): RunEnd => {
  if ("steps" in trace) {
    return modelEndOf(trace, entries);
  }
  switch (trace.task) {
    case "proactive_hold": {
      return {
        outcome: "held",
        reason: `${wakeReasonText[trace.reason]} It waits until ${trace.heldUntil}.`,
      };
    }
    case "proactive_fold": {
      return {
        outcome: "skipped",
        reason: wakeReasonText[wakeReasonOfFold[trace.reason]],
      };
    }
    case "scheduled_task_skip": {
      return { outcome: "skipped", reason: wakeReasonText.budget };
    }
    case "reminder_delivery": {
      return failedWhen(trace.error);
    }
    case "trigger_check":
    case "stored_script_run": {
      return failedWhen(trace.failureKind);
    }
    case "night_review": {
      return {
        outcome: trace.result === "night_review_failed" ? "failed" : "done",
        reason: trace.reviewSteps
          .map(({ step, result }) => `${step}: ${result}`)
          .join(", "),
      };
    }
    default: {
      return trace satisfies never;
    }
  }
};

const toolNamesOf = (trace: ModelTrace) => [
  ...new Set(
    trace.steps.flatMap(({ toolCalls }) =>
      toolCalls.flatMap(({ name, scriptRun }) => [
        name,
        ...(scriptRun?.reads ?? []).map(({ tool }) => tool),
        ...(scriptRun?.intents ?? []).map(({ tool }) => tool),
      ])
    )
  ),
];

export const traceRunIdPrefix = "trace-";

export const labRunOfTrace = (
  { sequence, recordedAt, trace }: StoredTurnTrace,
  entries: readonly JournalEntry[]
): LabRun => ({
  id: `${traceRunIdPrefix}${sequence}`,
  recordedAt,
  eventId: trace.eventId,
  kind: trace.task,
  ...runEndOf(trace, entries),
  ...("steps" in trace
    ? {
        tools: toolNamesOf(trace),
        modelSteps: trace.steps.length,
        costUsd: trace.usage.costUsd,
      }
    : { tools: [], modelSteps: 0, costUsd: null }),
});

export const starterOfTask = {
  reply: "A message or a tap of the Owner.",
  scheduled_task: "A Schedule with a task for the model came due.",
  proactive: "A Schedule for a message that Billy starts came due.",
  proactive_hold: "A Schedule for a message that Billy starts came due.",
  proactive_fold: "A Schedule for a message that Billy starts came due.",
  scheduled_task_skip: "A Schedule with a task for the model came due.",
  reminder_delivery: "A Reminder came due.",
  job_turn: "The next step of a Background Job.",
  trigger: "A watch found something.",
  trigger_check: "A record that a watch looks at changed, or its time came.",
  stored_script_run: "A Schedule with a stored Script came due.",
  night_review: "The Schedule of the Night Review came due.",
} satisfies Record<TurnTrace["task"], string>;

const deliveryIn = (entries: readonly JournalEntry[]) => {
  const records = entries.map(({ record }) => record);
  return {
    planned: records.findLast((record) => record._tag === "ReplyPlanned"),
    wasSent: records.some((record) => record._tag === "ReplySent"),
  };
};

export const ownerGotOf = (
  trace: TurnTrace | undefined,
  entries: readonly JournalEntry[]
): OpenedLabRun["ownerGot"] => {
  const nothing = { result: "nothing", text: null, emoji: null } as const;
  if (trace?.task === "reminder_delivery") {
    return {
      result: trace.error === null ? "sent" : "not_sent",
      text: trace.text,
      emoji: null,
    };
  }
  const { planned, wasSent } = deliveryIn(entries);
  const wasReplaced =
    trace !== undefined && "restart" in trace && trace.restart !== undefined;
  if (planned === undefined || wasReplaced) {
    return nothing;
  }
  return {
    result: wasSent ? "sent" : "not_sent",
    text: planned.text,
    emoji: planned.reaction?.emoji ?? null,
  };
};
