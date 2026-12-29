import { Effect, Schema } from "effect";

import type { ApprovalRunOutcome } from "../approval/approval-answering.ts";
import { targetArguments } from "../approval/deciding-values.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import {
  recordedTool,
  unconfirmedToolMessage,
} from "../personal-agent/recorded-tool.ts";
import { spokenChange } from "../receipt/spoken-change.ts";
import { sameTarget } from "../receipt/target-label.ts";
import { changing } from "../receipt/tool-change.ts";
import { connectionField } from "./connections-input-fields.ts";
import { connectionsToolName } from "./connections-tool-names.ts";
import type { ConnectionOp } from "./connections-tool-names.ts";
import type { McpCatalogEntry } from "./mcp-catalog.ts";
import { mcpConnectionRecordsOf } from "./mcp-connection-records.ts";
import type { McpRevocation } from "./mcp-hub-contract.ts";
import { entryOrFail, stateOrFail } from "./mcp-tool-services.ts";
import type { McpToolServices } from "./mcp-tool-services.ts";

const DisconnectMcpConnectionInput = Schema.Struct({
  op: Schema.Literal("disconnect" satisfies ConnectionOp),
  connection: connectionField,
});

const DisconnectOutputSchema = Schema.Struct({
  connection: Schema.String,
  status: Schema.Literal("disconnected"),
  notice: Schema.String,
});

type DisconnectOutput = typeof DisconnectOutputSchema.Type;

const noticeOf = (
  { displayName, signIn }: McpCatalogEntry,
  revocation: McpRevocation
) => {
  if (signIn?._tag === "ApiKey") {
    return `${displayName} is disconnected. The agent has no access to it now, and its API key is deleted here. The key still works at the service until the Owner deletes it in the settings of ${displayName}.`;
  }
  const base = `${displayName} is disconnected. The agent has no access to it now, and its tokens are deleted here.`;
  if (revocation === "failed") {
    return `${base} The service did not confirm that it revoked the token. Tell the Owner that they can remove Billy in the settings of ${displayName}.`;
  }
  return base;
};

const approvedRunOutcomeOf = (
  output: DisconnectOutput
): ApprovalRunOutcome => ({
  result: "executed",
  output,
});

export const disconnectMcpConnectionTool = (
  services: McpToolServices,
  eventId: string
) =>
  recordedTool<
    typeof DisconnectMcpConnectionInput.Type,
    DisconnectOutput,
    ToolFailed,
    McpCatalogEntry
  >(
    { eventId, progress: services.progress, redactor: services.redactor },
    {
      name: connectionsToolName,
      description:
        "{connection}: disconnect a connected service. Its tokens are deleted here, and revoked at the service where possible.",
      inputSchema: DisconnectMcpConnectionInput,
      change: changing("disconnect of a service"),
      decidingValues: ({ connection }) =>
        Effect.succeed(
          targetArguments(
            "connection",
            [connection],
            mcpConnectionRecordsOf(services.catalog)
          )
        ),
      callClass: "AlwaysAsk",
      resolve: Effect.fnUntraced(function* resolveDisconnect({ connection }) {
        const entry = yield* entryOrFail(services.catalog, connection);
        yield* stateOrFail(services, entry);
        return entry;
      }),
      approvalSummary: (entry) => `Disconnect ${entry.displayName}`,
      targetLabel: (entry) =>
        sameTarget(
          `disconnect of ${entry.displayName}`,
          spokenChange("disconnect", entry.displayName, [entry.displayName])
        ),
      hasExternalEffect: true as const,
      approvedRunOutcomeOf,
      failureMessage:
        "The disconnect did not finish. Tell the Owner that it failed.",
      work: Effect.fnUntraced(function* disconnectWork(entry) {
        const outcome = yield* services.hub.disconnect(entry.catalogId);
        if (outcome.outcome !== "disconnected") {
          return yield* Effect.fail(
            new ToolFailed({
              message: `${unconfirmedToolMessage} The disconnect of ${entry.displayName} did not finish. Tell the Owner that it is not confirmed and that they can ask again.`,
              unconfirmed: true,
            })
          );
        }
        yield* services.removeConnection(entry.catalogId, outcome.revocation);
        yield* services.hub.acknowledgeRemoval(entry.catalogId);
        return {
          connection: entry.displayName,
          status: "disconnected" as const,
          notice: noticeOf(entry, outcome.revocation),
        };
      }),
    }
  );
