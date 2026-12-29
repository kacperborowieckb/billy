import type { ModelMessage } from "ai";
import { and, eq } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";

import {
  ModelMessageJsonSchema,
  ModelMessageSchema,
} from "../model-gateway/model-message-schema.ts";
import type { ModelTask } from "../model-gateway/model-provider.ts";
import { ToolDefinitionsJsonSchema } from "../model-gateway/tool-definition-schema.ts";
import type { ToolDefinition } from "../model-gateway/tool-definition-schema.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { codeStatusMessageOf } from "../personal-agent/approval-status-row.ts";
import { Conversation } from "../personal-agent/conversation.ts";
import { historyWithoutReasoning } from "../personal-agent/history-without-reasoning.ts";
import { makeRemovedInputStubber } from "../personal-agent/removed-input-stubs.ts";
import type {
  ConversationRowKind,
  RequestPartKind,
} from "../personal-agent/storage-values.ts";
import { withCurrentCalls } from "../settings/earlier-setting-calls.ts";
import { sha256Hex } from "../sha256-hex.ts";
import { withCallCopies } from "./step-response.ts";
import type { CallTexts, StepResponse } from "./step-response.ts";
import { traceRequestParts } from "./trace-storage-schema.ts";
import type { traceStepResponses } from "./trace-storage-schema.ts";
import { messagesHashOf } from "./traced-request.ts";
import type {
  PointedRequest,
  SentConversationRows,
  TracedRequestRecord,
} from "./traced-request.ts";

export type ReplayedPart =
  | RequestPartKind
  | "conversation_rows"
  | "tail"
  | "step_response";

export interface ReplayProblem {
  readonly part: ReplayedPart;
  readonly reason: "missing" | "changed" | "removed_by_forget";
}

export interface ReplayedRequest {
  readonly system: string;
  readonly toolDefinitions: readonly ToolDefinition[];
  readonly messages: readonly ModelMessage[];
}

export type TurnReplay =
  | { readonly _tag: "Replayed"; readonly request: ReplayedRequest }
  | {
      readonly _tag: "RecordedInFull";
      readonly system: string;
      readonly messages: readonly ModelMessage[];
    }
  | {
      readonly _tag: "PartsDiffer";
      readonly problems: readonly ReplayProblem[];
    };

export type PartCheck<Value> =
  | { readonly _tag: "Found"; readonly value: Value }
  | {
      readonly _tag: "Problem";
      readonly problem: ReplayProblem;
      readonly changedCopy: Option.Option<Value>;
    };

export interface ReplayedParts {
  readonly system: PartCheck<string>;
  readonly toolDefinitions: PartCheck<readonly ToolDefinition[]>;
  readonly ownerContext?: PartCheck<ModelMessage>;
  readonly conversationRows?: PartCheck<readonly ModelMessage[]>;
  readonly tail: PartCheck<readonly ModelMessage[]>;
}

const found = <Value>(value: Value): PartCheck<Value> => ({
  _tag: "Found",
  value,
});

const problemWith = <Value>(
  part: ReplayedPart,
  reason: ReplayProblem["reason"],
  changedCopy: Option.Option<Value> = Option.none()
): PartCheck<Value> => ({
  _tag: "Problem",
  problem: { part, reason },
  changedCopy,
});

const decodeToolDefinitions = Schema.decodeUnknownOption(
  ToolDefinitionsJsonSchema
);
const decodeMessage = Schema.decodeUnknownOption(ModelMessageJsonSchema);

const checkedPart = Effect.fnUntraced(function* checkedPart<Value>(
  part: { readonly kind: RequestPartKind; readonly task: ModelTask },
  hash: string,
  decode: (content: string) => Option.Option<Value>
) {
  const { database } = yield* AgentStorage;
  const [row] = yield* database
    .select({
      content: traceRequestParts.content,
      removedByForget: traceRequestParts.removedByForget,
    })
    .from(traceRequestParts)
    .where(
      and(
        eq(traceRequestParts.kind, part.kind),
        eq(traceRequestParts.task, part.task),
        eq(traceRequestParts.hash, hash)
      )
    );
  if (row === undefined) {
    return problemWith<Value>(part.kind, "missing");
  }
  if (row.removedByForget) {
    return problemWith<Value>(part.kind, "removed_by_forget");
  }
  const decoded = decode(row.content);
  if ((yield* sha256Hex(row.content)) !== hash || Option.isNone(decoded)) {
    return problemWith(part.kind, "changed", decoded);
  }
  return found(decoded.value);
});

interface StoredRow {
  readonly kind: ConversationRowKind;
  readonly stored: ModelMessage;
}

const sentFormsOf = (
  rows: readonly StoredRow[]
): readonly (readonly ModelMessage[])[] => {
  const stored = rows.map((row) => row.stored);
  const current = stored.map(withCurrentCalls);
  const withStatuses = current.map((message, index) =>
    rows[index]?.kind === "approval_status"
      ? codeStatusMessageOf(message)
      : message
  );
  return [
    stored,
    current,
    withStatuses,
    withStatuses.map(makeRemovedInputStubber()),
  ];
};

const checkedRows = Effect.fnUntraced(function* checkedRows(
  sent: SentConversationRows
) {
  const conversation = yield* Conversation;
  const rows = yield* conversation.sentRows(sent);
  const storedRows = Option.all(
    rows.map(({ kind, message }) =>
      decodeMessage(message).pipe(Option.map((stored) => ({ kind, stored })))
    )
  );
  if (rows.length === 0 && sent.hash !== (yield* messagesHashOf([]))) {
    return problemWith<readonly ModelMessage[]>("conversation_rows", "missing");
  }
  const sentForms = storedRows.pipe(
    Option.map(sentFormsOf),
    Option.getOrElse(() => [])
  );
  for (const form of sentForms) {
    if ((yield* messagesHashOf(form)) === sent.hash) {
      return found(form);
    }
  }
  return problemWith<readonly ModelMessage[]>("conversation_rows", "changed");
});

const checkedMessages = Effect.fnUntraced(function* checkedMessages(
  part: "tail" | "step_response",
  messages: readonly ModelMessage[],
  hash: string
) {
  return (yield* messagesHashOf(messages)) === hash
    ? found(messages)
    : problemWith(part, "changed", Option.some(messages));
});

const decodeMessages = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Array(ModelMessageSchema))
);

export const checkedResponseOf = (
  { messages, hash }: StepResponse,
  toolCalls: readonly CallTexts[]
) =>
  checkedMessages("step_response", withCallCopies(messages, toolCalls), hash);

export const replayedResponseOf = Effect.fnUntraced(
  function* replayedResponseOf(
    row: typeof traceStepResponses.$inferSelect | undefined,
    toolCalls: readonly CallTexts[]
  ) {
    if (row === undefined) {
      return problemWith<readonly ModelMessage[]>("step_response", "missing");
    }
    if (row.removedByForget) {
      return problemWith<readonly ModelMessage[]>(
        "step_response",
        "removed_by_forget"
      );
    }
    const messages = decodeMessages(row.messages);
    return Option.isNone(messages)
      ? problemWith<readonly ModelMessage[]>("step_response", "changed")
      : yield* checkedResponseOf(
          { messages: messages.value, hash: row.hash },
          toolCalls
        );
  }
);

export const sentFormOfHistory = (
  task: ModelTask,
  messages: readonly ModelMessage[]
): readonly ModelMessage[] =>
  task === "background_job" ? messages : historyWithoutReasoning(messages);

export const replayedPartsOf = Effect.fnUntraced(function* replayedPartsOf(
  task: ModelTask,
  request: PointedRequest
) {
  const system = yield* checkedPart(
    { kind: "system", task },
    request.systemHash,
    Option.some
  );
  const toolDefinitions = yield* checkedPart(
    { kind: "tool_definitions", task },
    request.toolDefinitionsHash,
    decodeToolDefinitions
  );
  const { ownerContextHash, conversationRows } = request;
  return {
    system,
    toolDefinitions,
    ...(ownerContextHash === undefined
      ? {}
      : {
          ownerContext: yield* checkedPart(
            { kind: "owner_context", task },
            ownerContextHash,
            decodeMessage
          ),
        }),
    ...(conversationRows === undefined
      ? {}
      : { conversationRows: yield* checkedRows(conversationRows) }),
    tail: yield* checkedMessages("tail", request.tail, request.tailHash),
  } satisfies ReplayedParts;
});

const replayPointedRequest = Effect.fnUntraced(function* replayPointedRequest(
  task: ModelTask,
  request: PointedRequest
) {
  const parts: ReplayedParts = yield* replayedPartsOf(task, request);
  const { system, toolDefinitions, ownerContext, conversationRows, tail } =
    parts;
  if (
    system._tag === "Found" &&
    toolDefinitions._tag === "Found" &&
    ownerContext?._tag !== "Problem" &&
    conversationRows?._tag !== "Problem" &&
    tail._tag === "Found"
  ) {
    return {
      _tag: "Replayed",
      request: {
        system: system.value,
        toolDefinitions: toolDefinitions.value,
        messages: [
          ...(ownerContext === undefined ? [] : [ownerContext.value]),
          ...sentFormOfHistory(task, [
            ...(conversationRows?.value ?? []),
            ...tail.value,
          ]),
        ],
      },
    } satisfies TurnReplay;
  }
  return {
    _tag: "PartsDiffer",
    problems: [
      system,
      toolDefinitions,
      ownerContext,
      conversationRows,
      tail,
    ].flatMap((check) => (check?._tag === "Problem" ? [check.problem] : [])),
  } satisfies TurnReplay;
});

export interface ReplayableTrace {
  readonly task: ModelTask;
  readonly request: TracedRequestRecord;
}

export const replayTurn = ({ task, request }: ReplayableTrace) =>
  request.kind === "copy"
    ? Effect.succeed<TurnReplay>({
        _tag: "RecordedInFull",
        system: request.system,
        messages: request.messages,
      })
    : replayPointedRequest(task, request);
