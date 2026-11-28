import { Option, Schema } from "effect";

import type {
  AllowRuleSubject,
  AllowRuleTarget,
} from "../approval/allow-rule.ts";
import { mcpCatalogToolOf, mcpEntryOf } from "./mcp-catalog.ts";
import { isMcpDeletion } from "./mcp-deletion.ts";
import { callMcpToolToolName } from "./mcp-tool-names.ts";
import { mcpCallRiskClass, mcpCopyOf } from "./mcp-tool-services.ts";
import type { CallServices, McpCallInput } from "./mcp-tool-services.ts";

const decodeTarget = Schema.decodeUnknownOption(
  Schema.Struct({ connection: Schema.String, tool: Schema.String })
);

export const mcpAllowRuleTargetOf = (
  toolName: string,
  input: unknown
): Option.Option<AllowRuleTarget> =>
  toolName === callMcpToolToolName
    ? decodeTarget(input).pipe(
        Option.map(({ connection, tool }) => ({
          catalogId: connection,
          tool,
        }))
      )
    : Option.none();

export const mcpAllowRuleSubjectOf = (
  services: CallServices,
  input: McpCallInput
): AllowRuleSubject | undefined => {
  const entry = mcpEntryOf(services.catalog, input.connection);
  const listed =
    entry === undefined ? undefined : mcpCatalogToolOf(entry, input.tool);
  const copy = mcpCopyOf(services.copies, input.connection, input.tool);
  if (
    listed === undefined ||
    copy === undefined ||
    mcpCallRiskClass(services, input) !== "needsApproval" ||
    copy.annotations.destructiveHint === true ||
    isMcpDeletion(listed.deletion, input.arguments ?? {}) ||
    (listed.fingerprint !== undefined &&
      listed.fingerprint !== copy.fingerprint)
  ) {
    return;
  }
  return {
    catalogId: input.connection,
    tool: input.tool,
    fingerprint: copy.fingerprint,
  };
};
