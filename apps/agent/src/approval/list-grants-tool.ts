import { Effect } from "effect";

import { mcpEntryOf } from "../mcp/mcp-catalog.ts";
import type { McpCatalog } from "../mcp/mcp-catalog.ts";
import { NoToolInput } from "../model-gateway/agent-tool.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { RecordedToolServices } from "../personal-agent/recorded-tool.ts";
import { calledToolOfGrantKind } from "./grant.ts";
import type { Grants } from "./grants.ts";
import { listGrantsToolName } from "./list-grants-tool-name.ts";

export const grantsNotListedMessage =
  "The list could not be read. Tell the Owner that you could not look at what is allowed without asking.";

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
      name: listGrantsToolName,
      ability: {
        group: "Permissions",
        hint: "Show what you can do in a connected service without asking.",
      },
      description:
        "List what the Owner allowed you to do without asking: each permission for one kind of send to one target, with how often it was used. Call it when the Owner asks what you can do without asking. Code adds the list under your reply, with a Revoke button for each line, so do not repeat the lines. You cannot create or revoke a permission. An empty list means that each such call asks the Owner first.",
      inputSchema: NoToolInput,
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
