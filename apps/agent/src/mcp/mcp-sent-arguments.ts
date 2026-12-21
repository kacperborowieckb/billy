import { mcpCatalogToolOf } from "./mcp-catalog.ts";
import type { McpCatalogEntry } from "./mcp-catalog.ts";
import { argumentsWithOwnerConfirmation } from "./mcp-owner-confirmation.ts";
import { mcpCopyOf } from "./mcp-tool-services.ts";
import type { McpCallInput, McpToolServices } from "./mcp-tool-services.ts";

interface SentCall {
  readonly entry: McpCatalogEntry;
  readonly input: McpCallInput;
  readonly approvedByOwner: boolean;
}

export const sentArgumentsOf = (
  services: McpToolServices,
  { entry, input, approvedByOwner }: SentCall
) =>
  argumentsWithOwnerConfirmation({
    confirmationArgument: mcpCatalogToolOf(entry, input.tool)
      ?.confirmationArgument,
    inputSchema: mcpCopyOf(services.copies, input.connection, input.tool)
      ?.inputSchema,
    args: input.arguments ?? {},
    approvedByOwner,
  });
