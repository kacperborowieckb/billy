import type { JSONSchema7 } from "ai";
import { Effect, Schema } from "effect";

import { loadToolsToolName } from "../deferred-tools/load-tools-names.ts";
import {
  LoadToolsInput,
  loadToolsFailureMessage,
} from "../deferred-tools/load-tools-tool.ts";
import { toolsToLoad } from "../deferred-tools/tools-to-load.ts";
import type { LoadableTools } from "../deferred-tools/tools-to-load.ts";
import { deferredMarkOf } from "../model-gateway/deferred-mark.ts";
import { abilityOf } from "../model-gateway/tool-ability.ts";
import type { ToolAbility } from "../model-gateway/tool-ability.ts";
import type { ToolDefinition } from "../model-gateway/tool-definition-schema.ts";
import { ToolFailed } from "../model-gateway/tool-failed.ts";
import { noToolHost } from "../model-gateway/tool-host.ts";
import type { ToolDeclaration, ToolHost } from "../model-gateway/tool-host.ts";

export interface TriedDefinitions {
  readonly tools: readonly ToolDefinition[];
  readonly abilities: ReadonlyMap<string, ToolAbility>;
  readonly isStopped: () => boolean;
}

const declarationOf = ({
  name,
  description,
  inputSchema,
  ...tool
}: ToolDefinition): ToolDeclaration => ({
  name,
  description,
  inputSchema: inputSchema as JSONSchema7,
  execution: name === loadToolsToolName ? "run" : "ends_loop",
  choosesInput: false,
  ...deferredMarkOf(tool),
});

const loadableToolsOf = ({
  tools,
  abilities,
}: TriedDefinitions): LoadableTools =>
  Object.fromEntries(
    tools.map(({ name, description, ...tool }) => [
      name,
      {
        description,
        ...abilityOf({ ability: abilities.get(name) }),
        ...deferredMarkOf(tool),
      },
    ])
  );

const decodeLoadToolsInput = Schema.decodeUnknownEffect(LoadToolsInput);

export const definitionsToolHost = (tried: TriedDefinitions): ToolHost => ({
  ...noToolHost,
  declarations: Effect.succeed(tried.tools.map(declarationOf)),
  run: (call) =>
    call.toolName === loadToolsToolName
      ? decodeLoadToolsInput(call.input).pipe(
          Effect.map(({ names }) => toolsToLoad(loadableToolsOf(tried), names)),
          Effect.mapError(
            () => new ToolFailed({ message: loadToolsFailureMessage })
          )
        )
      : noToolHost.run(call),
  endStep: Effect.sync(() => ({ stopsTurn: tried.isStopped() })),
});
