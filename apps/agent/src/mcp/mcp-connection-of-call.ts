import { Option, Schema } from "effect";

import { holdsUntrustedContent } from "../notes/note.ts";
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
  input: unknown,
  output: unknown
): readonly string[] =>
  mcpToolNames.has(toolName)
    ? decodeTarget(input).pipe(
        Option.match({
          onNone: () =>
            toolName === findMcpToolsToolName
              ? untrustedFoundConnectionsOf(output).map(
                  ({ connection }) => connection
                )
              : [],
          onSome: ({ connection }) => [connection],
        })
      )
    : [];

const AllConnectionsAnswerSchema = Schema.Struct({
  connections: Schema.Array(Schema.Unknown),
});

const FoundConnectionSchema = Schema.Struct({
  connection: Schema.String,
  name: Schema.String,
});

const decodeAllConnectionsAnswer = Schema.decodeUnknownOption(
  AllConnectionsAnswerSchema
);
const decodeFoundConnection = Schema.decodeUnknownOption(FoundConnectionSchema);

const JsonOutputSchema = Schema.Struct({
  type: Schema.Literal("json"),
  value: Schema.Unknown,
});

const decodeJsonOutput = Schema.decodeUnknownOption(JsonOutputSchema);

const answerValueOf = (output: unknown) =>
  Option.match(decodeJsonOutput(output), {
    onNone: () => output,
    onSome: ({ value }) => value,
  });

const foundGroupsOf = (output: unknown) =>
  Option.match(decodeAllConnectionsAnswer(answerValueOf(output)), {
    onNone: () => [],
    onSome: ({ connections }) => connections,
  });

export const foundConnectionsOf = (output: unknown) =>
  foundGroupsOf(output).flatMap((group) =>
    Option.toArray(decodeFoundConnection(group))
  );

export const untrustedFoundConnectionsOf = (output: unknown) =>
  foundGroupsOf(output).flatMap((group) =>
    holdsUntrustedContent(group)
      ? Option.toArray(decodeFoundConnection(group))
      : []
  );
