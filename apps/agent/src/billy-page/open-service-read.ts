import { Effect } from "effect";

import { Journal } from "../journal/journal.ts";
import { frozenReadServicesOf } from "../mcp/frozen-read-services.ts";
import { runFrozenRead } from "../mcp/frozen-read.ts";
import type { FrozenReadServices } from "../mcp/frozen-read.ts";
import { journalMcpCall } from "../mcp/mcp-call-journal.ts";
import { mcpEntryOf } from "../mcp/mcp-catalog.ts";
import { McpConnections } from "../mcp/mcp-connections.ts";
import { McpHubPort } from "../mcp/mcp-hub-contract.ts";
import type { ReadService } from "./read-page-source.ts";
import { serviceReadProblemOf } from "./service-read-problem.ts";

export const serviceReadOfOpen = Effect.fnUntraced(function* serviceReadOfOpen(
  behavior: FrozenReadServices["behavior"]
) {
  const connections = yield* McpConnections;
  const hub = yield* McpHubPort;
  const journal = yield* Journal;
  const readService: ReadService = Effect.fnUntraced(function* readService({
    read,
    eventId,
  }) {
    const { connection, tool } = read;
    const services = yield* frozenReadServicesOf(behavior, connection).pipe(
      Effect.provideService(McpConnections, connections),
      Effect.provideService(McpHubPort, hub),
      Effect.orDie
    );
    const outcome = yield* runFrozenRead(services, read);
    if (outcome.status !== undefined) {
      yield* journalMcpCall(journal, {
        _tag: "McpToolCalled",
        eventId,
        catalogId: connection,
        tool,
        callClass: "Read",
        status: outcome.status,
      });
    }
    if (outcome._tag === "Read") {
      return outcome;
    }
    const service =
      mcpEntryOf(services.catalog, connection)?.displayName ?? connection;
    return {
      _tag: "Unread",
      problem: serviceReadProblemOf(outcome.failureKind, service),
      detail: outcome.failureKind,
    };
  });
  return readService;
});
