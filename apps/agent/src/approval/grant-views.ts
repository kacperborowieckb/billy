import type { GrantsFrame, GrantView } from "@repo/contracts/grants";
import { Effect } from "effect";

import { mcpEntryOf } from "../mcp/mcp-catalog.ts";
import type { McpCatalog } from "../mcp/mcp-catalog.ts";
import { calledToolOfGrantKind } from "./grant.ts";
import { Grants } from "./grants.ts";

export const grantsFrame = Effect.fnUntraced(function* grantsFrame(
  catalog: McpCatalog
) {
  const live = yield* (yield* Grants).listLive;
  return {
    _tag: "Grants",
    grants: live.map((grant): GrantView => {
      const { catalogId, tool } = calledToolOfGrantKind(grant.kind);
      return {
        grantId: grant.grantId,
        target: grant.target,
        service: mcpEntryOf(catalog, catalogId)?.displayName ?? catalogId,
        tool,
        uses: grant.uses,
        ...(grant.lastUsedAt === null ? {} : { lastUsedAt: grant.lastUsedAt }),
      };
    }),
  } satisfies GrantsFrame;
});

export const revokeGrant = Effect.fnUntraced(function* revokeGrant(
  catalog: McpCatalog,
  grantId: string
) {
  yield* (yield* Grants).revoke(grantId);
  return yield* grantsFrame(catalog);
});
