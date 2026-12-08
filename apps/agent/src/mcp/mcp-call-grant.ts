import { grantKindOf, grantTargetOf } from "../approval/grant.ts";
import type { CallGrant } from "../approval/grant.ts";
import { mcpMarkedCallClassOf } from "./mcp-always-ask.ts";
import { mcpCatalogToolOf, mcpEntryOf } from "./mcp-catalog.ts";
import { mcpCallClass, pinnedMcpCopyOf } from "./mcp-tool-services.ts";
import type { CallServices, McpCallInput } from "./mcp-tool-services.ts";

export const mcpCallGrantOf = (
  services: CallServices,
  input: McpCallInput
): CallGrant | undefined => {
  const entry = mcpEntryOf(services.catalog, input.connection);
  const listed =
    entry === undefined ? undefined : mcpCatalogToolOf(entry, input.tool);
  if (
    entry === undefined ||
    listed?.grantTarget === undefined ||
    pinnedMcpCopyOf(services, entry, input.tool) === undefined ||
    mcpCallClass(services, input) !== "Lasting"
  ) {
    return;
  }
  const args = input.arguments ?? {};
  const { send, deletion } = listed;
  if (
    send === undefined ||
    mcpMarkedCallClassOf({ send }, args) === undefined ||
    (deletion !== undefined &&
      mcpMarkedCallClassOf({ deletion }, args) !== undefined)
  ) {
    return;
  }
  const target = grantTargetOf(args[listed.grantTarget]);
  return target === undefined
    ? undefined
    : {
        kind: grantKindOf(entry.catalogId, input.tool),
        argument: `arguments.${listed.grantTarget}`,
        target,
      };
};
