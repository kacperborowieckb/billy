import type { JSONValue } from "ai";
import { Result } from "effect";

import { withTextValuesRemoved } from "../model-gateway/stored-input.ts";
import { boundedMcpArgumentsOf } from "./mcp-bounded-arguments.ts";
import { chosenMcpCallOf } from "./mcp-call-connection.ts";
import { mcpCatalogToolOf, mcpEntryOf } from "./mcp-catalog.ts";
import { mcpCopyOf } from "./mcp-tool-services.ts";
import type { McpCallInput, McpToolServices } from "./mcp-tool-services.ts";

const storedInputWithConnection = (
  services: Pick<McpToolServices, "catalog" | "copies" | "readIds">,
  input: Omit<McpCallInput, "connection"> & {
    readonly connection?: string | undefined;
  },
  chosenConnection: string | undefined
): JSONValue => {
  const entry =
    chosenConnection === undefined
      ? undefined
      : mcpEntryOf(services.catalog, chosenConnection);
  const listed =
    entry === undefined ? undefined : mcpCatalogToolOf(entry, input.tool);
  const copy =
    entry === undefined
      ? undefined
      : mcpCopyOf(services.copies, entry.catalogId, input.tool);
  const args = input.arguments ?? {};
  const keptArguments =
    entry === undefined || copy === undefined
      ? { kept: {}, complete: Object.keys(args).length === 0 }
      : boundedMcpArgumentsOf({
          entry,
          copy,
          args,
          isReadId: (id) =>
            services.readIds.get(entry.catalogId)?.has(id) === true,
        });
  const kept = {
    ...(entry === undefined || input.connection === undefined
      ? {}
      : { connection: entry.catalogId }),
    ...(listed === undefined ? {} : { tool: listed.name }),
    ...(Object.keys(keptArguments.kept).length === 0
      ? {}
      : { arguments: keptArguments.kept }),
  };
  return withTextValuesRemoved(
    kept,
    (input.connection === undefined || entry !== undefined) &&
      listed !== undefined &&
      keptArguments.complete,
    input
  ) as JSONValue;
};

export const storedMcpCallInputOf = (
  services: Pick<McpToolServices, "catalog" | "copies" | "readIds" | "states">,
  input: Omit<McpCallInput, "connection"> & {
    readonly connection?: string | undefined;
  }
) =>
  storedInputWithConnection(
    services,
    input,
    Result.match(chosenMcpCallOf(services, input), {
      onFailure: () => "",
      onSuccess: ({ connection }) => connection,
    })
  );
