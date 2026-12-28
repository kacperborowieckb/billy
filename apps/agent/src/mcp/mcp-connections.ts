import { and, desc, eq, lte, sql } from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Option, Schema } from "effect";

import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { mcpConnectionStates } from "../personal-agent/storage-values.ts";
import type { McpConnectionState } from "../personal-agent/storage-values.ts";
import type { McpCatalog, McpCatalogEntry } from "./mcp-catalog.ts";
import { isMcpEntrySetUp } from "./mcp-operator-clients.ts";
import type { OperatorClients } from "./mcp-operator-clients.ts";
import {
  mcpConnectRequests,
  mcpConnections,
  mcpOwnItems,
  mcpReadIds,
  mcpTools,
} from "./mcp-schema.ts";
import { McpToolCopySchema } from "./mcp-tool-copy.ts";
import type { McpToolCopy } from "./mcp-tool-copy.ts";

export const McpConnectionStateSchema = Schema.Literals(mcpConnectionStates);

export const maxKeptReadIdsPerConnection = 1000;

export interface McpConnectionRecord {
  readonly catalogId: string;
  readonly state: McpConnectionState;
}

const AnnotationsJsonSchema = Schema.fromJsonString(
  McpToolCopySchema.fields.annotations
);

const InputSchemaJsonSchema = Schema.fromJsonString(
  McpToolCopySchema.fields.inputSchema
);

const decodeAnnotations = Schema.decodeUnknownEffect(AnnotationsJsonSchema);
const decodeInputSchema = Schema.decodeUnknownEffect(InputSchemaJsonSchema);
const encodeAnnotations = Schema.encodeSync(AnnotationsJsonSchema);
const encodeInputSchema = Schema.encodeSync(InputSchemaJsonSchema);

const makeMcpConnections = (
  catalogOf: () => McpCatalog,
  operatorClients: OperatorClients
) => {
  const isSetUp = (entry: McpCatalogEntry) =>
    isMcpEntrySetUp(entry, operatorClients);
  return Effect.gen(function* makeMcpConnectionsEffect() {
    const catalog = catalogOf();
    const { database } = yield* AgentStorage;

    const states = database
      .select({
        catalogId: mcpConnections.catalogId,
        state: mcpConnections.state,
      })
      .from(mcpConnections)
      .pipe(Effect.map((rows): readonly McpConnectionRecord[] => rows));

    const stateOf = Effect.fnUntraced(function* stateOf(catalogId: string) {
      const rows = yield* database
        .select({ state: mcpConnections.state })
        .from(mcpConnections)
        .where(eq(mcpConnections.catalogId, catalogId));
      return rows.at(0)?.state;
    });

    const setState = Effect.fnUntraced(function* setState(
      catalogId: string,
      state: McpConnectionState
    ) {
      const updatedAt = DateTime.formatIso(yield* DateTime.now);
      yield* database
        .insert(mcpConnections)
        .values({ catalogId, state, updatedAt })
        .onConflictDoUpdate({
          target: mcpConnections.catalogId,
          set: { state, updatedAt },
        });
    });

    const signIns = database
      .select({
        catalogId: mcpConnections.catalogId,
        signInId: mcpConnections.signInId,
      })
      .from(mcpConnections)
      .pipe(
        Effect.map(
          (rows) =>
            new Map(
              rows.flatMap(({ catalogId, signInId }) =>
                signInId === null ? [] : [[catalogId, signInId] as const]
              )
            )
        )
      );

    const recordSignIn = (catalogId: string, signInId: string) =>
      database
        .update(mcpConnections)
        .set({ signInId })
        .where(eq(mcpConnections.catalogId, catalogId))
        .pipe(Effect.asVoid);

    const tools = Effect.fnUntraced(function* tools(catalogId: string) {
      const rows = yield* database
        .select()
        .from(mcpTools)
        .where(eq(mcpTools.catalogId, catalogId));
      const copies: McpToolCopy[] = [];
      for (const row of rows) {
        copies.push({
          name: row.name,
          description: row.description,
          inputSchema: yield* decodeInputSchema(row.inputSchema),
          annotations: yield* decodeAnnotations(row.annotations),
        });
      }
      return copies;
    });

    const replaceTools = (catalogId: string, copy: readonly McpToolCopy[]) =>
      database.transaction(() =>
        Effect.gen(function* replaceToolsEffect() {
          yield* database
            .delete(mcpTools)
            .where(eq(mcpTools.catalogId, catalogId));
          yield* Effect.forEach(
            copy,
            (tool) =>
              database.insert(mcpTools).values({
                catalogId,
                name: tool.name,
                description: tool.description,
                inputSchema: encodeInputSchema(tool.inputSchema),
                annotations: encodeAnnotations(tool.annotations),
              }),
            { discard: true }
          );
        })
      );

    const readIds = database
      .select({
        catalogId: mcpReadIds.catalogId,
        resultId: mcpReadIds.resultId,
      })
      .from(mcpReadIds)
      .pipe(
        Effect.map((rows) => {
          const byConnection = new Map<string, Set<string>>();
          for (const { catalogId, resultId } of rows) {
            const ids = byConnection.get(catalogId) ?? new Set<string>();
            byConnection.set(catalogId, ids.add(resultId));
          }
          return byConnection;
        })
      );

    const forgetReadIdsBeyondLimit = Effect.fnUntraced(
      function* forgetReadIdsBeyondLimit(catalogId: string) {
        const [newestToForget] = yield* database
          .select({ sequence: mcpReadIds.sequence })
          .from(mcpReadIds)
          .where(eq(mcpReadIds.catalogId, catalogId))
          .orderBy(desc(mcpReadIds.sequence))
          .limit(1)
          .offset(maxKeptReadIdsPerConnection);
        if (newestToForget !== undefined) {
          yield* database
            .delete(mcpReadIds)
            .where(
              and(
                eq(mcpReadIds.catalogId, catalogId),
                lte(mcpReadIds.sequence, newestToForget.sequence)
              )
            );
        }
      }
    );

    const rememberReadIds = (catalogId: string, ids: readonly string[]) =>
      database.transaction(() =>
        Effect.gen(function* rememberReadIdsEffect() {
          if ((yield* stateOf(catalogId)) === undefined) {
            return;
          }
          for (const resultId of new Set(ids)) {
            yield* database
              .delete(mcpReadIds)
              .where(
                and(
                  eq(mcpReadIds.catalogId, catalogId),
                  eq(mcpReadIds.resultId, resultId)
                )
              );
            yield* database.insert(mcpReadIds).values({ catalogId, resultId });
          }
          yield* forgetReadIdsBeyondLimit(catalogId);
        })
      );

    const ownItemVersionOf = (catalogId: string, itemId: string) =>
      database
        .select({ version: mcpOwnItems.version })
        .from(mcpOwnItems)
        .where(
          and(
            eq(mcpOwnItems.catalogId, catalogId),
            eq(mcpOwnItems.itemId, itemId)
          )
        )
        .pipe(
          Effect.map(([kept]) =>
            Option.fromNullishOr(kept).pipe(
              Option.map(({ version }) => version)
            )
          )
        );

    const keepOwnItem = (catalogId: string, itemId: string, version: string) =>
      database.transaction(() =>
        Effect.gen(function* keepOwnItemEffect() {
          if ((yield* stateOf(catalogId)) === undefined) {
            return;
          }
          yield* database
            .insert(mcpOwnItems)
            .values({ catalogId, itemId, version })
            .onConflictDoUpdate({
              target: [mcpOwnItems.catalogId, mcpOwnItems.itemId],
              set: { version },
            });
        })
      );

    const requestConnect = (eventId: string, catalogId: string) =>
      database
        .insert(mcpConnectRequests)
        .values({ eventId, catalogId })
        .onConflictDoNothing();

    const connectRequestsOf = (eventId: string) =>
      database
        .select({ catalogId: mcpConnectRequests.catalogId })
        .from(mcpConnectRequests)
        .where(eq(mcpConnectRequests.eventId, eventId))
        .orderBy(sql`rowid`)
        .pipe(Effect.map((rows) => rows.map(({ catalogId }) => catalogId)));

    const settleConnectRequests = (eventId: string) =>
      database
        .delete(mcpConnectRequests)
        .where(eq(mcpConnectRequests.eventId, eventId));

    const remove = (catalogId: string) =>
      database.transaction(() =>
        Effect.gen(function* removeEffect() {
          const removed = yield* database
            .delete(mcpConnections)
            .where(eq(mcpConnections.catalogId, catalogId))
            .returning({ catalogId: mcpConnections.catalogId });
          yield* database
            .delete(mcpTools)
            .where(eq(mcpTools.catalogId, catalogId));
          yield* database
            .delete(mcpConnectRequests)
            .where(eq(mcpConnectRequests.catalogId, catalogId));
          yield* database
            .delete(mcpReadIds)
            .where(eq(mcpReadIds.catalogId, catalogId));
          yield* database
            .delete(mcpOwnItems)
            .where(eq(mcpOwnItems.catalogId, catalogId));
          return removed.length > 0;
        })
      );

    return {
      catalog,
      isSetUp,
      remove,
      states,
      stateOf,
      setState,
      signIns,
      recordSignIn,
      tools,
      replaceTools,
      readIds,
      rememberReadIds,
      ownItemVersionOf,
      keepOwnItem,
      requestConnect,
      connectRequestsOf,
      settleConnectRequests,
    };
  });
};

export class McpConnections extends Context.Service<
  McpConnections,
  Effect.Success<ReturnType<typeof makeMcpConnections>>
>()("McpConnections") {
  static readonly layer = (
    catalogOf: () => McpCatalog,
    operatorClients: OperatorClients
  ) =>
    Layer.effect(
      McpConnections,
      makeMcpConnections(catalogOf, operatorClients)
    );
}
