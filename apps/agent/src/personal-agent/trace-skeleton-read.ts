import { and, eq } from "drizzle-orm";
import { Effect, Option, Predicate, Schema } from "effect";

import { Journal } from "../journal/journal.ts";
import { mcpEntryOf } from "../mcp/mcp-catalog.ts";
import { McpConnections } from "../mcp/mcp-connections.ts";
import { fingerprintedMcpCopiesOf } from "../mcp/mcp-tool-fingerprint.ts";
import type { FingerprintedMcpToolCopy } from "../mcp/mcp-tool-fingerprint.ts";
import { mcpCallRiskClass } from "../mcp/mcp-tool-services.ts";
import { ToolDefinitionsJsonSchema } from "../model-gateway/tool-definitions.ts";
import { traceSkeletonOf } from "../tracing/trace-skeleton.ts";
import type {
  KnownMcpConnection,
  TraceSkeletonContext,
} from "../tracing/trace-skeleton.ts";
import { traceRequestParts } from "../tracing/trace-storage-schema.ts";
import { TurnTraces } from "../tracing/turn-trace.ts";
import type { StoredTurnTrace } from "../tracing/turn-trace.ts";
import { AgentStorage } from "./agent-storage.ts";

const decodeToolDefinitions = Schema.decodeUnknownOption(
  ToolDefinitionsJsonSchema
);

const offeredToolNamesOf = Effect.fnUntraced(function* offeredToolNamesOf({
  trace,
}: StoredTurnTrace) {
  if (
    (trace.task !== "reply" &&
      trace.task !== "scheduled_task" &&
      trace.task !== "proactive") ||
    trace.request.kind !== "pointer"
  ) {
    return new Set<string>();
  }
  const { database } = yield* AgentStorage;
  const [part] = yield* database
    .select({ content: traceRequestParts.content })
    .from(traceRequestParts)
    .where(
      and(
        eq(traceRequestParts.kind, "tool_definitions"),
        eq(traceRequestParts.task, trace.task),
        eq(traceRequestParts.hash, trace.request.toolDefinitionsHash)
      )
    );
  const definitions = Option.getOrElse(
    decodeToolDefinitions(part?.content),
    () => []
  );
  return new Set(definitions.map(({ name }) => name));
});

const inputPropertyNamesOf = (copy: FingerprintedMcpToolCopy | undefined) => {
  const properties = copy?.inputSchema["properties"];
  return new Set(
    Predicate.isObject(properties) && !Array.isArray(properties)
      ? Object.keys(properties)
      : []
  );
};

const failureKindOf = Effect.fnUntraced(function* failureKindOf(
  eventId: string
) {
  const journal = yield* Journal;
  const entries = yield* journal.readForEvent(eventId);
  return entries.flatMap(({ record }) =>
    record._tag === "TurnFailed" && record.failure !== undefined
      ? [record.failure.kind]
      : []
  )[0];
});

const skeletonContextOf = Effect.fnUntraced(function* skeletonContextOf(
  stored: StoredTurnTrace
) {
  const connections = yield* McpConnections;
  const states = new Map(
    (yield* connections.states).map(({ catalogId, state }) => [
      catalogId,
      state,
    ])
  );
  const copies = new Map<string, readonly FingerprintedMcpToolCopy[]>();
  for (const catalogId of states.keys()) {
    const tools = yield* connections.tools(catalogId);
    copies.set(
      catalogId,
      yield* Effect.promise(() => fingerprintedMcpCopiesOf(tools))
    );
  }
  const connectionOf = (catalogId: string): KnownMcpConnection | undefined => {
    const entry = mcpEntryOf(connections.catalog, catalogId);
    if (entry === undefined) {
      return undefined;
    }
    const copy = copies.get(catalogId) ?? [];
    return {
      toolNames: new Set([
        ...entry.tools.map(({ name }) => name),
        ...copy.map(({ name }) => name),
      ]),
      argumentNamesOf: (tool) =>
        inputPropertyNamesOf(copy.find(({ name }) => name === tool)),
    };
  };
  return {
    offeredToolNames: yield* offeredToolNamesOf(stored),
    connectionOf,
    riskClassOf: ({ connection, tool, arguments: args }) =>
      copies.get(connection)?.some(({ name }) => name === tool) === true
        ? mcpCallRiskClass(
            { catalog: connections.catalog, copies, states },
            { connection, tool, arguments: args }
          )
        : undefined,
    failureKind: yield* failureKindOf(stored.trace.eventId),
  } satisfies TraceSkeletonContext;
});

export const traceSkeletonFor = Effect.fnUntraced(function* traceSkeletonFor(
  sequence: number
) {
  const traces = yield* TurnTraces;
  const stored = yield* traces.readSequence(sequence);
  if (stored === undefined) {
    return null;
  }
  return traceSkeletonOf(stored, yield* skeletonContextOf(stored));
});
