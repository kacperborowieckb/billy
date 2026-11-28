import { Option, Schema } from "effect";

import { callMcpToolToolName, findMcpToolsToolName } from "./mcp-tool-names.ts";

const decodeTarget = Schema.decodeUnknownOption(
  Schema.Struct({ connection: Schema.String })
);

const mcpToolNames: ReadonlySet<string> = new Set([
  callMcpToolToolName,
  findMcpToolsToolName,
]);

export const mcpConnectionOfCall = (
  toolName: string,
  input: unknown
): readonly string[] =>
  mcpToolNames.has(toolName)
    ? decodeTarget(input).pipe(
        Option.match({
          onNone: () => [],
          onSome: ({ connection }) => [connection],
        })
      )
    : [];
