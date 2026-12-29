import { asc, eq } from "drizzle-orm";
import { Effect, Option } from "effect";

import type { TextMask } from "../contact-details/contact-detail-mask.ts";
import type { ModelTask } from "../model-gateway/model-provider.ts";
import { sentLimitsOf } from "../model-gateway/sent-limits.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { holdsLeftOutFile } from "../tracing/left-out-files.ts";
import type { StoredModelCall } from "../tracing/model-call-traces.ts";
import { checkedResponseOf, replayedPartsOf } from "../tracing/trace-replay.ts";
import { modelCallTraces } from "../tracing/trace-storage-schema.ts";
import { labGateOf } from "./lab-gate.ts";
import { markedPartOf, partWithNoContent } from "./lab-moment.ts";
import type { StepResponsePart } from "./lab-moment.ts";
import type {
  LabRun,
  LabRunLink,
  LabStep,
  Moment,
  RunRequest,
} from "./lab-run-schema.ts";

export const modelCallRunIdPrefix = "call-";

type CallStep = StoredModelCall["record"]["steps"][number];

const kindOf = (task: ModelTask) =>
  task === "background_job" ? "browser_task" : task;

const purposeOfTask: Readonly<Partial<Record<ModelTask, string>>> = {
  auto_review: "The gate asked the reviewer about a tool call.",
  background_job: "A Background Job read a page for its Browser Task.",
  compaction: "The conversation became long, so the model made a summary.",
  file_extract: "Billy read the text of a document or a photo.",
  goal_planning: "The Night Review or a Goal needed a plan.",
  memory_review: "The Night Review looked for new facts.",
  outcome_review: "The Night Review looked at the messages that Billy started.",
  page_look: "Billy looked at pictures of a page that it made.",
  quiet_look: "A Quiet Look looked for something useful.",
  reminder_check: "Billy checked if a Reminder is still necessary.",
  style_writer: "The Owner said something about the style of Billy.",
};

export const starterOfModelCall = ({ task }: StoredModelCall) =>
  purposeOfTask[task] ?? "Code of Billy called the model.";

const endOf = ({
  end,
  failureKind,
}: StoredModelCall["record"]): Pick<LabRun, "outcome" | "reason"> => {
  switch (end) {
    case "answered": {
      return { outcome: "done", reason: null };
    }
    case "step_limit": {
      return {
        outcome: "failed",
        reason: "The call reached its limit of model steps.",
      };
    }
    case "stopped": {
      return {
        outcome: "unfinished",
        reason: "Code stopped the call before it ended.",
      };
    }
    default: {
      return {
        outcome: "failed",
        reason: `The model call failed: ${failureKind ?? "unknown reason"}.`,
      };
    }
  }
};

const totalOf = (values: readonly (number | null)[]) => {
  if (values.length === 0) {
    return null;
  }
  let total = 0;
  for (const value of values) {
    if (value === null) {
      return null;
    }
    total += value;
  }
  return total;
};

export const usageOfModelCall = ({
  record: { steps },
}: StoredModelCall): LabStep["usage"] => {
  const totalOfField = (field: keyof CallStep["usage"]) =>
    totalOf(steps.map(({ usage }) => usage[field]));
  return {
    inputTokens: totalOfField("inputTokens"),
    outputTokens: totalOfField("outputTokens"),
    cachedInputTokens: totalOfField("cachedInputTokens"),
    costUsd: totalOfField("costUsd"),
  };
};

const toolNamesOf = ({ content }: StoredModelCall) =>
  content.pipe(
    Option.map(({ steps }) => [
      ...new Set(
        steps.flatMap(({ toolCalls }) => toolCalls.map(({ name }) => name))
      ),
    ]),
    Option.getOrElse(() => [])
  );

export const labRunOfModelCall = (call: StoredModelCall): LabRun => ({
  id: `${modelCallRunIdPrefix}${call.sequence}`,
  recordedAt: call.recordedAt,
  eventId: call.eventId,
  kind: kindOf(call.task),
  ...endOf(call.record),
  tools: toolNamesOf(call),
  modelSteps: call.record.steps.length,
  costUsd: usageOfModelCall(call).costUsd,
});

const noContentPartOf = ({ removedByForget }: StoredModelCall) =>
  partWithNoContent(removedByForget ? "removed_by_forget" : "changed");

const withFileMark = <Part extends StepResponsePart>(part: Part): Part =>
  part.content !== null && holdsLeftOutFile(part.content)
    ? { ...part, marks: [...part.marks, "file_left_out"] }
    : part;

export const requestOfModelCall = Effect.fnUntraced(
  function* requestOfModelCall(call: StoredModelCall, cleanText: TextMask) {
    const { task, systemHash, toolDefinitionsHash, record, content } = call;
    const { system, toolDefinitions, tail } = yield* replayedPartsOf(task, {
      kind: "pointer",
      systemHash,
      toolDefinitionsHash,
      tailHash: record.messagesHash,
      tail: Option.match(content, {
        onNone: () => [],
        onSome: ({ messages }) => messages,
      }),
    });
    const moment: Moment = {
      step: 1,
      modelId: record.modelId,
      reasoningEffort: record.reasoningEffort,
      ...sentLimitsOf(record),
      system: markedPartOf(system, cleanText),
      toolDefinitions: markedPartOf(toolDefinitions, cleanText),
      messages: [
        {
          section: "tail",
          ...(Option.isNone(content)
            ? noContentPartOf(call)
            : withFileMark(markedPartOf(tail, cleanText))),
        },
      ],
    };
    return { state: "kept", moment } satisfies RunRequest;
  }
);

export const stepsOfModelCall = (call: StoredModelCall, cleanText: TextMask) =>
  Effect.forEach(
    call.record.steps,
    Effect.fnUntraced(function* stepOfModelCall(
      { usage, responseHash },
      index
    ) {
      const kept = Option.getOrUndefined(call.content)?.steps[index];
      if (kept === undefined) {
        return {
          step: index + 1,
          response: noContentPartOf(call),
          usage,
          toolCalls: [],
        } satisfies LabStep;
      }
      const check = yield* checkedResponseOf(
        { messages: kept.response, hash: responseHash },
        kept.toolCalls
      );
      return {
        step: index + 1,
        response: withFileMark(markedPartOf(check, cleanText)),
        usage,
        toolCalls: kept.toolCalls.map((toolCall) => ({
          ...toolCall,
          gate: labGateOf(toolCall, undefined),
          review: null,
          scriptRun: null,
        })),
      } satisfies LabStep;
    })
  );

export const modelCallLinksOfEvent = Effect.fnUntraced(
  function* modelCallLinksOfEvent(eventId: string) {
    const { database } = yield* AgentStorage;
    const calls = yield* database
      .select({
        sequence: modelCallTraces.sequence,
        recordedAt: modelCallTraces.recordedAt,
        task: modelCallTraces.task,
      })
      .from(modelCallTraces)
      .where(eq(modelCallTraces.eventId, eventId))
      .orderBy(asc(modelCallTraces.sequence));
    return calls.map(({ sequence, recordedAt, task }): LabRunLink => ({
      id: `${modelCallRunIdPrefix}${sequence}`,
      recordedAt,
      name: kindOf(task).replaceAll("_", " "),
    }));
  }
);
