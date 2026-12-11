import { Effect, Predicate } from "effect";

import type { McpCallOutput } from "./mcp-call-output.ts";
import { mcpCatalogToolOf, mcpEntryOf } from "./mcp-catalog.ts";
import { mcpCallKind } from "./mcp-tool-services.ts";
import type {
  CallServices,
  McpCallInput,
  McpToolServices,
} from "./mcp-tool-services.ts";

type ReadIdServices = CallServices &
  Pick<McpToolServices, "rememberReadIds" | "containerReads">;

const containerOfRead = (
  { catalog }: Pick<CallServices, "catalog">,
  call: McpCallInput
) => {
  const entry = mcpEntryOf(catalog, call.connection);
  const argument =
    entry === undefined
      ? undefined
      : mcpCatalogToolOf(entry, call.tool)?.containerArgument;
  const container =
    argument === undefined ? undefined : call.arguments?.[argument];
  return Predicate.isString(container) ? container : undefined;
};

const keepContainerReadIds = (
  services: ReadIdServices,
  call: McpCallInput,
  ids: readonly string[]
) => {
  const container = containerOfRead(services, call);
  if (container !== undefined) {
    services.containerReads.keep(call.connection, container, ids);
  }
};

export const rememberResultIds = (
  services: ReadIdServices,
  call: McpCallInput,
  { status, resultIds }: McpCallOutput
) => {
  if (
    mcpCallKind(services, call) !== "read" ||
    status !== "done" ||
    resultIds === undefined
  ) {
    return Effect.void;
  }
  const ids = resultIds.map(({ id }) => String(id));
  keepContainerReadIds(services, call, ids);
  return services
    .rememberReadIds(call.connection, ids)
    .pipe(
      Effect.catchCause((cause) =>
        Effect.logError("The ids of the MCP result were not kept", cause)
      )
    );
};
