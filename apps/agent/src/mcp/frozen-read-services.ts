import { Effect } from "effect";

import type { FrozenReadServices } from "./frozen-read.ts";
import { McpConnections } from "./mcp-connections.ts";
import { McpHubPort } from "./mcp-hub-contract.ts";
import { fingerprintedMcpCopiesOf } from "./mcp-tool-fingerprint.ts";

export const frozenReadServicesOf = Effect.fnUntraced(
  function* frozenReadServicesOf(
    behavior: FrozenReadServices["behavior"],
    connection: string
  ) {
    const connections = yield* McpConnections;
    const tools = yield* connections.tools(connection);
    const state = yield* connections.stateOf(connection);
    return {
      catalog: connections.catalog,
      copies: new Map([
        [
          connection,
          yield* Effect.promise(() => fingerprintedMcpCopiesOf(tools)),
        ],
      ]),
      states: new Map(state === undefined ? [] : [[connection, state]]),
      hub: yield* McpHubPort,
      behavior,
    } satisfies FrozenReadServices;
  }
);
