import { Effect, Schema } from "effect";

import { targetArguments } from "../approval/deciding-values.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import { connectionField } from "./connections-input-fields.ts";
import { connectionsToolName } from "./connections-tool-names.ts";
import type { ConnectionOp } from "./connections-tool-names.ts";
import type { McpCatalogEntry } from "./mcp-catalog.ts";
import { mcpConnectionRecordsOf } from "./mcp-connection-records.ts";
import { entryOrFail } from "./mcp-tool-services.ts";
import type { McpToolServices } from "./mcp-tool-services.ts";

const ConnectMcpServerInput = Schema.Struct({
  op: Schema.Literal("connect" satisfies ConnectionOp),
  connection: connectionField,
});

const nextStepOf = ({ displayName, signIn }: McpCatalogEntry) =>
  signIn?._tag === "ApiKey"
    ? `enter the API key of ${displayName} on the page that opens, never in the chat`
    : `agree at ${displayName}`;

export const connectMcpServerTool = (
  services: McpToolServices,
  eventId: string
) =>
  recordedTool(
    { eventId, progress: services.progress, redactor: services.redactor },
    {
      name: connectionsToolName,
      description:
        "{connection}: offer the Owner a Connect button for a supported service that is not ready. Code sends the button after your reply, and the Owner signs in at the service.",
      inputSchema: ConnectMcpServerInput,
      callClass: "AlwaysAsk",
      ownerTap: "InTheRun",
      decidingValues: ({ connection }) =>
        Effect.succeed(
          targetArguments(
            "connection",
            [connection],
            mcpConnectionRecordsOf(services.catalog)
          )
        ),
      failureMessage: "The Connect button could not be prepared.",
      work: Effect.fnUntraced(function* connectWork({
        connection,
      }: {
        readonly connection: string;
      }) {
        const entry = yield* entryOrFail(services.catalog, connection);
        if (services.states.get(entry.catalogId) === "ready") {
          return yield* Effect.fail(
            new ToolFailed({
              message: `${entry.displayName} is already connected. Tell the Owner.`,
            })
          );
        }
        if (!services.isSetUp(entry)) {
          return yield* Effect.fail(
            new ToolFailed({
              message: `${entry.displayName} is not set up on this Instance, so the Owner cannot connect it yet. Tell the Owner: "${entry.displayName} is not set up on this Instance." The Operator of this Instance must set it up first.`,
            })
          );
        }
        if (!services.states.has(entry.catalogId)) {
          yield* services.hub.acknowledgeRemoval(entry.catalogId);
        }
        yield* services.requestConnect(eventId, entry.catalogId);
        return {
          connection: entry.displayName,
          notice: `Code sends a Connect button for ${entry.displayName} after your reply. Tell the Owner to tap it and ${nextStepOf(entry)}. Do not write a link.`,
        };
      }),
    }
  );
