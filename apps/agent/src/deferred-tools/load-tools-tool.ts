import { Effect, Schema } from "effect";

import type { AgentTools } from "../model-gateway/agent-tool.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { RecordedToolServices } from "../personal-agent/recorded-tool.ts";
import { loadToolsToolName } from "./load-tools-names.ts";
import type { LoadedTools } from "./loaded-tools.ts";
import { toolsToLoad } from "./tools-to-load.ts";

export const LoadToolsInput = Schema.Struct({
  names: Schema.NonEmptyArray(
    Schema.NonEmptyString.pipe(
      Schema.annotate({
        description:
          "The name of a tool or of a group from your abilities list, for example change_schedule or Schedules. When you know neither, one English keyword.",
      })
    )
  ),
});

export const loadToolsFailureMessage =
  "The tools could not be loaded. Call this tool again.";

export const loadToolsTool = (
  services: RecordedToolServices,
  tools: AgentTools
) =>
  recordedTool<typeof LoadToolsInput.Type, LoadedTools, never>(services, {
    name: loadToolsToolName,
    description:
      "Load the definitions of tools that your abilities list names and that you cannot call yet. Give every name that you need in one call. The name of a group loads each tool of the group. After the result you can call the loaded tools in this Turn and in later Turns. A load changes nothing for the Owner and does nothing that they asked for, so call the loaded tool next and do not tell the Owner about the load.",
    inputSchema: LoadToolsInput,
    callClass: "Read",
    failureMessage: loadToolsFailureMessage,
    work: ({ names }) => Effect.succeed(toolsToLoad(tools, names)),
  });
