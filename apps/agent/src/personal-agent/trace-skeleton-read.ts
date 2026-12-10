import { and, eq } from "drizzle-orm";
import { Effect, Option, Predicate, Schema } from "effect";

import { Journal } from "../journal/journal.ts";
import { mcpCatalogToolOf, mcpEntryOf } from "../mcp/mcp-catalog.ts";
import type { McpCatalogTool } from "../mcp/mcp-catalog.ts";
import { McpConnections } from "../mcp/mcp-connections.ts";
import { fingerprintedMcpCopiesOf } from "../mcp/mcp-tool-fingerprint.ts";
import type { FingerprintedMcpToolCopy } from "../mcp/mcp-tool-fingerprint.ts";
import { ToolDefinitionsJsonSchema } from "../model-gateway/tool-definitions.ts";
import { newestTracesLimit } from "../tracing/newest-traces-limit.ts";
import { traceSkeletonOf } from "../tracing/trace-skeleton.ts";
import type {
  KnownMcpConnection,
  RecordedMcpCall,
  TraceSkeletonContext,
} from "../tracing/trace-skeleton.ts";
import { traceRequestParts } from "../tracing/trace-storage-schema.ts";
import { TurnTraces } from "../tracing/turn-trace.ts";
import type { StoredTurnTrace } from "../tracing/turn-trace.ts";
import { AgentStorage } from "./agent-storage.ts";

const decodeToolDefinitions = Schema.decodeUnknownOption(
  ToolDefinitionsJsonSchema
);

const offeredToolsOf = Effect.fnUntraced(function* offeredToolsOf({
  trace,
}: StoredTurnTrace) {
  if (
    (trace.task !== "reply" &&
      trace.task !== "scheduled_task" &&
      trace.task !== "proactive" &&
      trace.task !== "trigger") ||
    trace.request.kind !== "pointer"
  ) {
    return new Map<string, ReadonlySet<string>>();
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
  return new Map(
    definitions.map(({ name, inputSchema }) => [
      name,
      propertyNamesOf(inputSchema),
    ])
  );
});

const PropertiesSchema = Schema.Struct({
  properties: Schema.Record(Schema.String, Schema.Unknown),
});

const decodeProperties = Schema.decodeUnknownOption(PropertiesSchema);

const propertyNamesOf = (inputSchema: unknown): ReadonlySet<string> =>
  new Set(
    Option.match(decodeProperties(inputSchema), {
      onNone: () => [],
      onSome: ({ properties }) => Object.keys(properties),
    })
  );

const inputPropertyNamesOf = (copy: FingerprintedMcpToolCopy | undefined) => {
  const properties = copy?.inputSchema["properties"];
  return new Set(
    Predicate.isObject(properties) && !Array.isArray(properties)
      ? Object.keys(properties)
      : []
  );
};

const isReviewedDefinition = (
  listed: McpCatalogTool | undefined,
  copy: FingerprintedMcpToolCopy | undefined
) =>
  copy !== undefined &&
  listed !== undefined &&
  (copy.fingerprint === listed.fingerprint ||
    copy.fingerprint === listed.drafted?.fingerprint);

const journalFactsOf = Effect.fnUntraced(function* journalFactsOf(
  eventId: string,
  connectionOf: TraceSkeletonContext["connectionOf"]
) {
  const journal = yield* Journal;
  const entries = yield* journal.readForEvent(eventId);
  const records = entries.map(({ record }) => record);
  return {
    failureKind: records.flatMap((record) =>
      record._tag === "TurnFailed" && record.failure !== undefined
        ? [record.failure.kind]
        : []
    )[0],
    mcpCalls: records.flatMap((record): RecordedMcpCall[] => {
      if (record._tag !== "McpToolCalled") {
        return [];
      }
      const connection = connectionOf(record.catalogId);
      return [
        {
          connection: connection === undefined ? "unknown" : record.catalogId,
          tool:
            connection?.toolNames.has(record.tool) === true
              ? record.tool
              : "unknown",
          ...(record.callClass === undefined
            ? {}
            : { callClass: record.callClass }),
          status: record.status,
        },
      ];
    }),
  };
});

type ReviewedCopies = ReadonlyMap<string, readonly FingerprintedMcpToolCopy[]>;

const reviewedCopiesOf = Effect.fnUntraced(function* reviewedCopiesOf() {
  const connections = yield* McpConnections;
  const copies = new Map<string, readonly FingerprintedMcpToolCopy[]>();
  for (const { catalogId } of yield* connections.states) {
    const tools = yield* connections.tools(catalogId);
    copies.set(
      catalogId,
      yield* Effect.promise(() => fingerprintedMcpCopiesOf(tools))
    );
  }
  return copies;
});

const skeletonContextOf = Effect.fnUntraced(function* skeletonContextOf(
  stored: StoredTurnTrace,
  copies: ReviewedCopies
) {
  const { catalog } = yield* McpConnections;
  const offeredTools = yield* offeredToolsOf(stored);
  const connectionOf = (catalogId: string): KnownMcpConnection | undefined => {
    const entry = mcpEntryOf(catalog, catalogId);
    if (entry === undefined) {
      return undefined;
    }
    const copy = copies.get(catalogId) ?? [];
    return {
      toolNames: new Set(entry.tools.map(({ name }) => name)),
      argumentNamesOf: (tool) => {
        const definition = copy.find(({ name }) => name === tool);
        return isReviewedDefinition(mcpCatalogToolOf(entry, tool), definition)
          ? inputPropertyNamesOf(definition)
          : new Set<string>();
      },
    };
  };
  return {
    offeredToolNames: new Set(offeredTools.keys()),
    inputFieldsOf: (tool) => offeredTools.get(tool) ?? new Set(),
    connectionOf,
    ...(yield* journalFactsOf(stored.trace.eventId, connectionOf)),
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
  return traceSkeletonOf(
    stored,
    yield* skeletonContextOf(stored, yield* reviewedCopiesOf())
  );
});

export const newestTraceSkeletons = Effect.fnUntraced(
  function* newestTraceSkeletons({
    since,
    last,
  }: {
    readonly since: string | undefined;
    readonly last: number | undefined;
  }) {
    const traces = yield* TurnTraces;
    const limit = last ?? newestTracesLimit;
    const newest = yield* traces.readNewest({ since, limit: limit + 1 });
    const shown = newest.slice(-limit);
    const copies = yield* reviewedCopiesOf();
    const skeletons = [];
    for (const stored of shown) {
      skeletons.push(
        traceSkeletonOf(stored, yield* skeletonContextOf(stored, copies))
      );
    }
    return {
      traces: skeletons,
      truncated: last === undefined && newest.length > limit,
    };
  }
);
