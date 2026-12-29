import { askForGrantTool } from "../approval/ask-for-grant-tool.ts";
import { grantsToolName } from "../approval/grants-tool-names.ts";
import type { GrantOp } from "../approval/grants-tool-names.ts";
import { listGrantsTool } from "../approval/list-grants-tool.ts";
import { mcpServicesOf } from "./run-services.ts";
import type { JoinedToolDeclaration } from "./tool-declaration.ts";

export const grantsTool: JoinedToolDeclaration<GrantOp> = {
  name: grantsToolName,
  about:
    "The lasting permissions of the Owner for changes in connected services. Only a tap of the Owner gives or revokes one.",
  ability: { group: "Permissions" },
  operations: [
    {
      op: "list",
      hint: "Show what you can do in a connected service without asking, when the Owner asks that.",
      facts: {
        reads: ["changes and Grants"],
        changes: [],
        needsOwner: "in the chat",
      },
      make: ({ services, eventId }) =>
        listGrantsTool({ ...services, catalog: services.mcp.catalog, eventId }),
    },
    {
      op: "ask",
      hint: "Ask for a lasting permission for one kind of change, only when the Owner asks in their own words to always allow it.",
      facts: {
        reads: ["connected services"],
        changes: ["Grants"],
        needsOwner: "in the chat",
      },
      make: (run) =>
        askForGrantTool({
          grants: run.services.grants,
          mcp: mcpServicesOf(run),
          burst: run.burst,
          eventId: run.eventId,
          progress: run.services.progress,
          redactor: run.services.redactor,
        }),
    },
  ],
};
