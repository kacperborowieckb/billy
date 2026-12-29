import { Effect, Schema } from "effect";

import { mcpEntryOf } from "../mcp/mcp-catalog.ts";
import type { McpCatalog } from "../mcp/mcp-catalog.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { RecordedToolServices } from "../personal-agent/recorded-tool.ts";
import { calledToolOfGrantKind } from "./grant.ts";
import { grantsToolName } from "./grants-tool-names.ts";
import type { GrantOp } from "./grants-tool-names.ts";
import type { Grants } from "./grants.ts";

export const grantsNotListedMessage =
  "The list could not be read. Tell the Owner that you could not look at what is allowed without asking.";

const ListGrantsInput = Schema.Struct({
  op: Schema.Literal("list" satisfies GrantOp),
});

export interface ListGrantsToolServices extends RecordedToolServices {
  readonly grants: Grants["Service"];
  readonly catalog: McpCatalog;
}

const usesText = (uses: number) =>
  uses === 1 ? "used 1 time" : `used ${uses} times`;

const listedGrantOf =
  (catalog: McpCatalog) =>
  ({
    grantId,
    kind,
    target,
    uses,
  }: Effect.Success<Grants["Service"]["listLive"]>[number]) => {
    const { catalogId, tool } = calledToolOfGrantKind(kind);
    const service = mcpEntryOf(catalog, catalogId)?.displayName ?? catalogId;
    return {
      grantId,
      target,
      line: `${service} ${tool} for ${target}: ${usesText(uses)}`,
    };
  };

export const listGrantsTool = ({
  grants,
  catalog,
  eventId,
  progress,
  redactor,
}: ListGrantsToolServices) =>
  recordedTool(
    { eventId, progress, redactor },
    {
      name: grantsToolName,
      description:
        "{}: what the Owner allowed you to do without asking. Code adds the list under your reply, with a Revoke button for each line, so do not repeat the lines.",
      inputSchema: ListGrantsInput,
      callClass: "Read",
      failureMessage: grantsNotListedMessage,
      work: () =>
        grants.listLive.pipe(
          Effect.map((live) => ({
            grants: live.map(listedGrantOf(catalog)),
          }))
        ),
    }
  );
