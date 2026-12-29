import type { ModelMessage } from "ai";
import { DateTime, Effect, Option } from "effect";

import { contactDetailMark } from "../contact-details/contact-detail-mask.ts";
import type { TextMask } from "../contact-details/contact-detail-mask.ts";
import type { ModelTask } from "../model-gateway/model-provider.ts";
import { withChangedPlainText } from "../schema-text.ts";
import { removedFromTrace } from "../tracing/read-tool-trace.ts";
import { redactedMark } from "../tracing/redactor.ts";
import {
  replayedPartsOf,
  replayedResponseOf,
  sentFormOfHistory,
} from "../tracing/trace-replay.ts";
import type { PartCheck, ReplayedParts } from "../tracing/trace-replay.ts";
import { storedStepResponsesOf } from "../tracing/trace-step-responses.ts";
import type { StoredTurnTrace, TurnTrace } from "../tracing/turn-trace.ts";
import type { LabRunLink, Moment, RunRequest } from "./lab-run-schema.ts";
import type { PartMark } from "./lab-values.ts";

type ModelTrace = Extract<TurnTrace, { readonly request: unknown }>;

export type StepResponsePart = MarkedPart<readonly ModelMessage[]>;

interface MarkedPart<Content> {
  readonly content: Content | null;
  readonly marks: readonly PartMark[];
}

const removalMarks = [redactedMark, contactDetailMark, removedFromTrace];

const textsOf = (content: unknown) => JSON.stringify(content);

const holdsRemovalMark = (content: unknown) =>
  removalMarks.some((mark) => textsOf(content).includes(mark));

const holdsUncleanText = (content: unknown, cleanText: TextMask) =>
  textsOf(withChangedPlainText(content, cleanText)) !== textsOf(content);

export const partWithNoContent = (mark: PartMark) => ({
  content: null,
  marks: [mark],
});

export const markedPartOf = <Content>(
  check: PartCheck<Content>,
  cleanText: TextMask
): MarkedPart<Content> => {
  if (check._tag === "Found") {
    return {
      content: check.value,
      marks: holdsUncleanText(check.value, cleanText) ? ["redacted"] : [],
    };
  }
  return check.changedCopy.pipe(
    Option.filter(holdsRemovalMark),
    Option.match({
      onNone: () => partWithNoContent(check.problem.reason),
      onSome: (content): MarkedPart<Content> => ({
        content,
        marks: ["redacted"],
      }),
    })
  );
};

const historyHasNoThinkingSince = DateTime.makeUnsafe(
  "2026-12-11T00:00:00.000Z"
);

const asSentPart = (
  { content, marks }: MarkedPart<readonly ModelMessage[]>,
  task: ModelTask,
  recordedAt: string
): MarkedPart<readonly ModelMessage[]> => {
  if (content === null) {
    return { content, marks };
  }
  const sent = sentFormOfHistory(task, content);
  const wasSentWithThinking =
    textsOf(sent) !== textsOf(content) &&
    DateTime.isLessThan(
      DateTime.makeUnsafe(recordedAt),
      historyHasNoThinkingSince
    );
  return {
    content: sent,
    marks: wasSentWithThinking ? [...marks, "thinking_left_out"] : marks,
  };
};

const copyMarksOf = (
  content: unknown,
  cleanText: TextMask
): readonly PartMark[] => [
  "copy_not_checked",
  ...(holdsRemovalMark(content) || holdsUncleanText(content, cleanText)
    ? (["redacted"] as const)
    : []),
];

const ownerContextSectionsOf = (
  { ownerContext }: ReplayedParts,
  cleanText: TextMask
) => {
  if (ownerContext === undefined) {
    return [];
  }
  const { content, marks } = markedPartOf(ownerContext, cleanText);
  return [
    {
      section: "owner_context" as const,
      content: content === null ? null : [content],
      marks,
    },
  ];
};

const firstMomentOf = Effect.fnUntraced(function* firstMomentOf(
  trace: ModelTrace,
  recordedAt: string,
  cleanText: TextMask
) {
  const { request, modelId, modelSettings } = trace;
  const model = {
    step: 1,
    modelId,
    reasoningEffort: modelSettings.reasoningEffort ?? null,
  };
  if (request.kind === "copy") {
    const { system, messages } = request;
    return {
      ...model,
      system: { content: system, marks: copyMarksOf(system, cleanText) },
      toolDefinitions: partWithNoContent("not_kept"),
      messages: [
        {
          section: "all_messages",
          content: messages,
          marks: copyMarksOf(messages, cleanText),
        },
      ],
    } satisfies Moment;
  }
  const task = trace.task === "job_turn" ? "background_job" : trace.task;
  const parts: ReplayedParts = yield* replayedPartsOf(task, request);
  return {
    ...model,
    system: markedPartOf(parts.system, cleanText),
    toolDefinitions: markedPartOf(parts.toolDefinitions, cleanText),
    messages: [
      ...ownerContextSectionsOf(parts, cleanText),
      ...(parts.conversationRows === undefined
        ? []
        : [
            {
              section: "conversation_rows" as const,
              ...asSentPart(
                markedPartOf(parts.conversationRows, cleanText),
                task,
                recordedAt
              ),
            },
          ]),
      {
        section: "tail",
        ...asSentPart(markedPartOf(parts.tail, cleanText), task, recordedAt),
      },
    ],
  } satisfies Moment;
});

const tasksWithHelperCalls: ReadonlySet<TurnTrace["task"]> = new Set([
  "night_review",
]);

export const requestInHelperCalls = (
  modelCalls: readonly LabRunLink[]
): RunRequest => ({
  state: modelCalls.length === 0 ? "not_kept" : "in_helper_calls",
});

export const runRequestOf = (
  { trace, recordedAt }: StoredTurnTrace,
  modelCalls: readonly LabRunLink[],
  cleanText: TextMask
) => {
  if ("request" in trace) {
    return firstMomentOf(trace, recordedAt, cleanText).pipe(
      Effect.map((moment): RunRequest => ({ state: "kept", moment }))
    );
  }
  return Effect.succeed<RunRequest>(
    tasksWithHelperCalls.has(trace.task)
      ? requestInHelperCalls(modelCalls)
      : { state: "no_model_call" }
  );
};

export const stepResponsesOf = Effect.fnUntraced(function* stepResponsesOf(
  { sequence, trace }: StoredTurnTrace,
  cleanText: TextMask
) {
  if (!("steps" in trace)) {
    return [];
  }
  const rows = yield* storedStepResponsesOf(sequence);
  return yield* Effect.forEach(trace.steps, ({ toolCalls }, index) =>
    rows.length === 0
      ? Effect.succeed<StepResponsePart>(partWithNoContent("not_kept"))
      : replayedResponseOf(
          rows.find(({ step }) => step === index + 1),
          toolCalls
        ).pipe(Effect.map((check) => markedPartOf(check, cleanText)))
  );
});
