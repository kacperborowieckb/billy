import type { ModelMessage } from "ai";
import { DateTime, Effect, Option } from "effect";

import { contactDetailMark } from "../contact-details/contact-detail-mask.ts";
import type { TextMask } from "../contact-details/contact-detail-mask.ts";
import { historyWithoutReasoning } from "../personal-agent/history-without-reasoning.ts";
import { withChangedPlainText } from "../schema-text.ts";
import { removedFromTrace } from "../tracing/read-tool-trace.ts";
import { redactedMark } from "../tracing/redactor.ts";
import { replayedPartsOf } from "../tracing/trace-replay.ts";
import type { PartCheck } from "../tracing/trace-replay.ts";
import type { StoredTurnTrace, TurnTrace } from "../tracing/turn-trace.ts";
import type { Moment, RunRequest } from "./lab-run-schema.ts";
import type { PartMark } from "./lab-values.ts";

type ModelTrace = Extract<TurnTrace, { readonly request: unknown }>;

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

const partWithNoContent = (mark: PartMark) => ({
  content: null,
  marks: [mark],
});

const markedPartOf = <Content>(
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
  recordedAt: string
): MarkedPart<readonly ModelMessage[]> => {
  if (content === null) {
    return { content, marks };
  }
  const sent = historyWithoutReasoning(content);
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
  if (request.kind === "copy" || trace.task === "job_turn") {
    const { system, messages } =
      request.kind === "copy"
        ? request
        : { system: null, messages: request.tail };
    return {
      ...model,
      system:
        system === null
          ? partWithNoContent("not_kept")
          : { content: system, marks: copyMarksOf(system, cleanText) },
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
  const parts = yield* replayedPartsOf(trace.task, request);
  const ownerContext = markedPartOf(parts.ownerContext, cleanText);
  return {
    ...model,
    system: markedPartOf(parts.system, cleanText),
    toolDefinitions: markedPartOf(parts.toolDefinitions, cleanText),
    messages: [
      {
        section: "owner_context",
        content: ownerContext.content === null ? null : [ownerContext.content],
        marks: ownerContext.marks,
      },
      {
        section: "conversation_rows",
        ...asSentPart(
          markedPartOf(parts.conversationRows, cleanText),
          recordedAt
        ),
      },
      {
        section: "tail",
        ...asSentPart(markedPartOf(parts.tail, cleanText), recordedAt),
      },
    ],
  } satisfies Moment;
});

const tasksWithUnkeptRequests: ReadonlySet<TurnTrace["task"]> = new Set([
  "night_review",
]);

export const runRequestOf = (
  { trace, recordedAt }: StoredTurnTrace,
  cleanText: TextMask
) => {
  if ("request" in trace) {
    return firstMomentOf(trace, recordedAt, cleanText).pipe(
      Effect.map((moment): RunRequest => ({ state: "kept", moment }))
    );
  }
  return Effect.succeed<RunRequest>({
    state: tasksWithUnkeptRequests.has(trace.task)
      ? "not_kept"
      : "no_model_call",
  });
};
