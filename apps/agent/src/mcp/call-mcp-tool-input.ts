import { Schema } from "effect";

import { resultSources } from "../approval/result-sources.ts";
import { addsNoSource } from "./mcp-call-output.ts";
import { callMcpToolToolName, findMcpToolsToolName } from "./mcp-tool-names.ts";
import { connectionDescription } from "./mcp-tool-services.ts";

export const CallMcpToolInput = Schema.Struct({
  connection: Schema.optionalKey(
    Schema.String.pipe(
      Schema.annotate({
        description: `${connectionDescription} Leave it out to let code choose the one ready Connection that has the tool.`,
      })
    )
  ),
  tool: Schema.String.pipe(
    Schema.annotate({
      description: `The exact name of a tool that ${findMcpToolsToolName} returned.`,
    })
  ),
  arguments: Schema.optionalKey(
    Schema.Record(Schema.String, Schema.Json).pipe(
      Schema.annotate({
        description:
          "The arguments of the tool, as its input schema describes them.",
      })
    )
  ),
});

export const callMcpToolResultSources = resultSources({
  toolName: callMcpToolToolName,
  inputSchema: CallMcpToolInput,
  sourcesOf: ({ connection }, output) =>
    connection === undefined || addsNoSource(output) ? [] : [connection],
  ownAccountsOf: ({ connection }) =>
    connection === undefined ? [] : [connection],
});
