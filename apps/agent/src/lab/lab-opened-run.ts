import type { JournalEntry } from "../journal/journal.ts";
import type { StoredTurnTrace, TurnTrace } from "../tracing/turn-trace.ts";
import type { wakeReasonRows } from "../wake-reason/wake-reason-schema.ts";
import { wakeReasonText } from "../wake-reason/wake-reason-text.ts";
import { labGateOf } from "./lab-gate.ts";
import type {
  Fact,
  LabJob,
  LabRun,
  LabStep,
  OpenedLabRun,
  RunRequest,
} from "./lab-run-schema.ts";
import { labRunOfTrace, ownerGotOf, starterOfTask } from "./lab-trace-run.ts";

type ModelTrace = Extract<TurnTrace, { readonly steps: unknown }>;

type WakeRow = typeof wakeReasonRows.$inferSelect;

export interface RunRecords {
  readonly entries: readonly JournalEntry[];
  readonly wakes: readonly WakeRow[];
  readonly jobs: readonly LabJob[];
}

export interface RunRequests {
  readonly request: RunRequest;
  readonly responses: readonly LabStep["response"][];
}

const shownElsewhere: ReadonlySet<string> = new Set([
  "task",
  "eventId",
  "modelId",
  "request",
  "steps",
  "reply",
  "error",
  "usage",
  "modelLatencyMillis",
  "reviews",
]);

const factValueOf = (value: unknown) =>
  typeof value === "string" ? value : JSON.stringify(value);

const detailsOf = (trace: TurnTrace): readonly Fact[] =>
  Object.entries(trace)
    .filter(([name, value]) => !shownElsewhere.has(name) && value !== undefined)
    .map(([name, value]) => ({ name, value: factValueOf(value) }));

const stepsOf = (
  trace: ModelTrace,
  responses: readonly LabStep["response"][]
): readonly LabStep[] =>
  trace.steps.map(({ toolCalls, usage }, index) => ({
    step: index + 1,
    response: responses[index] ?? { content: null, marks: ["not_kept"] },
    usage,
    toolCalls: toolCalls.map((call) => {
      const review = trace.reviews?.find(
        ({ toolCallId }) => toolCallId === call.callId
      );
      return {
        callId: call.callId,
        name: call.name,
        input: call.input,
        output: call.output,
        failed: call.failed,
        gate: labGateOf(call, review),
        review: review ?? null,
        scriptRun:
          call.scriptRun === undefined ? null : JSON.stringify(call.scriptRun),
      };
    }),
  }));

const modelFieldsOf = (trace: TurnTrace, responses: RunRequests["responses"]) =>
  "steps" in trace
    ? {
        steps: stepsOf(trace, responses),
        usage: trace.usage,
        modelLatencyMillis: trace.modelLatencyMillis,
        modelText: trace.reply,
        error: trace.error,
      }
    : withoutModelFields;

const withoutModelFields = {
  steps: [],
  usage: null,
  modelLatencyMillis: null,
  modelText: null,
  error: null,
};

const recordFieldsOf = ({ entries, jobs, wakes }: RunRecords) => ({
  jobs,
  wakes: wakes.map(({ subjectKind, subjectId, reason }) => ({
    subjectKind,
    subjectId,
    reason: wakeReasonText[reason],
  })),
  journal: entries.map(({ recordedAt, record: { _tag, ...fields } }) => ({
    recordedAt,
    kind: _tag,
    fields: JSON.stringify(fields),
  })),
});

export const openedRunOfTrace = (
  stored: StoredTurnTrace,
  { request, responses }: RunRequests,
  records: RunRecords
): OpenedLabRun => ({
  run: labRunOfTrace(stored, records.entries),
  startedBy: starterOfTask[stored.trace.task],
  request,
  ...modelFieldsOf(stored.trace, responses),
  ownerGot: ownerGotOf(stored.trace, records.entries),
  details: detailsOf(stored.trace),
  ...recordFieldsOf(records),
});

export const openedRunOfWake = (
  run: LabRun,
  records: RunRecords
): OpenedLabRun => ({
  run,
  startedBy: "A wake that left no Trace.",
  request: { state: "not_kept" },
  ...withoutModelFields,
  ownerGot: ownerGotOf(undefined, records.entries),
  details: [],
  ...recordFieldsOf(records),
});
