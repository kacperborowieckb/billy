import { connectMcpServerTool } from "../mcp/connect-mcp-server-tool.ts";
import { connectionsToolName } from "../mcp/connections-tool-names.ts";
import type { ConnectionOp } from "../mcp/connections-tool-names.ts";
import { disconnectMcpConnectionTool } from "../mcp/disconnect-mcp-connection-tool.ts";
import { mcpServicesOf } from "./run-services.ts";
import type { JoinedToolDeclaration } from "./tool-declaration.ts";

export const connectionsTool: JoinedToolDeclaration<ConnectionOp> = {
  name: connectionsToolName,
  about: "Connect and disconnect the services of the Owner.",
  ability: { group: "Connected services" },
  operations: [
    {
      op: "connect",
      hint: "Connect a service, or connect it again.",
      facts: {
        reads: [],
        changes: ["connections and devices"],
        needsOwner: "in the chat",
      },
      offerable: true,
      make: (run) => connectMcpServerTool(mcpServicesOf(run), run.eventId),
    },
    {
      op: "disconnect",
      hint: "Disconnect a connected service.",
      facts: {
        reads: [],
        changes: ["connections and devices"],
        needsOwner: "in the chat",
      },
      offerable: true,
      make: (run) =>
        disconnectMcpConnectionTool(mcpServicesOf(run), run.eventId),
    },
  ],
};
