import { Result } from "effect";

import { findMcpToolsToolName } from "./mcp-tool-names.ts";
import { mcpCopyOf } from "./mcp-tool-services.ts";
import type { CallServices } from "./mcp-tool-services.ts";

export interface ModelMcpCallInput {
  readonly connection?: string | undefined;
  readonly tool: string;
}

export type ChosenMcpCall<Input extends ModelMcpCallInput> = Omit<
  Input,
  "connection"
> & { readonly connection: string };

export const noConnectionHasToolText =
  "No ready MCP Connection has a tool named";

export const manyConnectionsHaveToolText =
  "More than one ready MCP Connection has a tool named";

const readyConnectionsWithTool = (services: CallServices, tool: string) =>
  services.catalog
    .filter(
      ({ catalogId }) =>
        services.states.get(catalogId) === "ready" &&
        mcpCopyOf(services.copies, catalogId, tool) !== undefined
    )
    .map(({ catalogId }) => catalogId);

const choiceRefusalOf = (tool: string, matches: readonly string[]) =>
  matches.length === 0
    ? `${noConnectionHasToolText} ${JSON.stringify(tool)}, so the call was refused. Call ${findMcpToolsToolName} to find the tool and its Connection.`
    : `${manyConnectionsHaveToolText} ${JSON.stringify(tool)}, so the call was refused. Call again with one of these ids as connection: ${matches.join(", ")}.`;

export const chosenMcpCallOf = <Input extends ModelMcpCallInput>(
  services: CallServices,
  input: Input
): Result.Result<ChosenMcpCall<Input>, string> => {
  if (input.connection !== undefined) {
    return Result.succeed({ ...input, connection: input.connection });
  }
  const matches = readyConnectionsWithTool(services, input.tool);
  const [only, ...others] = matches;
  return only !== undefined && others.length === 0
    ? Result.succeed({ ...input, connection: only })
    : Result.fail(choiceRefusalOf(input.tool, matches));
};
