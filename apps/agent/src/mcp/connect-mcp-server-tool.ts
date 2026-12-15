import { Effect, Schema } from "effect";

import { targetArguments } from "../approval/deciding-values.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { McpCatalogEntry } from "./mcp-catalog.ts";
import { mcpConnectionRecordsOf } from "./mcp-connection-records.ts";
import { connectMcpServerToolName } from "./mcp-tool-names.ts";
import { entryOrFail } from "./mcp-tool-services.ts";
import type { McpToolServices } from "./mcp-tool-services.ts";

const ConnectMcpServerInput = Schema.Struct({
  connection: Schema.String.pipe(
    Schema.annotate({
      description:
        "The catalog id of the service that the Owner wants to connect, as listed in the Owner Context Block.",
    })
  ),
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
      name: connectMcpServerToolName,
      ability: {
        group: "Connected services",
        hint: "Connect a service, or connect it again.",
      },
      description:
        "Offer the Owner a Connect button for a supported service that is not ready. It changes nothing. Code sends the button after your reply, and the Owner signs in at the service. Without a successful call of this tool in this Turn, no Connect button comes, so call it each time the Owner asks to connect, also after an earlier button. Never write a link yourself. After the call, tell the Owner to tap the button.",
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
