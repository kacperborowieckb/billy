import { Context, Effect } from "effect";

import { AllowRules } from "../approval/allow-rules.ts";
import { Journal } from "../journal/journal.ts";
import { McpConnections } from "../mcp/mcp-connections.ts";
import { McpHubPort } from "../mcp/mcp-hub-contract.ts";
import type { McpRevocation } from "../mcp/mcp-hub-contract.ts";
import { fingerprintedMcpCopiesOf } from "../mcp/mcp-tool-fingerprint.ts";
import type { FingerprintedMcpToolCopy } from "../mcp/mcp-tool-fingerprint.ts";
import { removeMcpConnection } from "../mcp/receive-mcp-copy.ts";
import { Notes } from "../notes/notes.ts";
import { OwnerPreferences } from "../preferences/owner-preferences.ts";
import { ProactiveMessages } from "../proactive/proactive-messages.ts";
import { Profile } from "../profile/profile.ts";
import { Schedules } from "../schedule/schedules.ts";
import { Redactor } from "../tracing/redactor.ts";
import { AgentStorage } from "./agent-storage.ts";
import { TurnProgress } from "./turn-progress.ts";

const mcpSnapshot = Effect.gen(function* mcpSnapshotEffect() {
  const connections = yield* McpConnections;
  const removalServices = Context.empty().pipe(
    Context.add(AgentStorage, yield* AgentStorage),
    Context.add(AllowRules, yield* AllowRules),
    Context.add(Journal, yield* Journal),
    Context.add(McpConnections, connections),
    Context.add(Schedules, yield* Schedules)
  );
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
  return {
    catalog: connections.catalog,
    states,
    copies,
    hub: yield* McpHubPort,
    requestConnect: connections.requestConnect,
    removeConnection: (catalogId: string, revocation: McpRevocation) =>
      removeMcpConnection(catalogId, revocation).pipe(
        Effect.provideContext(removalServices),
        Effect.tap(() =>
          Effect.sync(() => {
            states.delete(catalogId);
            copies.delete(catalogId);
          })
        )
      ),
  };
});

export const agentToolServices = Effect.gen(
  function* agentToolServicesEffect() {
    return {
      mcp: yield* mcpSnapshot,
      journal: yield* Journal,
      notes: yield* Notes,
      profile: yield* Profile,
      proactiveMessages: yield* ProactiveMessages,
      preferences: yield* OwnerPreferences,
      schedules: yield* Schedules,
      progress: yield* TurnProgress,
      redactor: yield* Redactor,
    };
  }
);
