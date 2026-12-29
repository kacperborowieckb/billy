import { listChangesToolOf } from "../personal-agent/list-changes-tool-of.ts";
import { profileLimitsOf } from "../profile/profile-limits.ts";
import { changesToolName } from "../receipt/changes-tool-names.ts";
import type { ChangeOp } from "../receipt/changes-tool-names.ts";
import { undoReceiptItemTool } from "../receipt/undo-receipt-item-tool.ts";
import { mcpServicesOf, ownerTimeZoneOf } from "./run-services.ts";
import type { JoinedToolDeclaration } from "./tool-declaration.ts";

export const changesTool: JoinedToolDeclaration<ChangeOp> = {
  name: changesToolName,
  about: "The changes that you made.",
  ability: { group: "Undo" },
  operations: [
    {
      op: "list",
      hint: "List what you changed, in the chat, in jobs, and at night, and the habits that you learned about your follow-ups.",
      facts: {
        reads: ["changes and Grants"],
        changes: [],
        needsOwner: "in the chat",
      },
      make: ({ services, eventId }) => listChangesToolOf(eventId, services),
    },
    {
      op: "undo",
      hint: 'Undo one change when the Owner asks for it in words, such as "undo that".',
      facts: {
        reads: ["changes and Grants"],
        changes: ["earlier changes"],
        needsOwner: "in the chat",
      },
      make: (run) => {
        const { services, eventId } = run;
        const { behavior } = services;
        return undoReceiptItemTool(
          {
            ...services,
            profileLimits: profileLimitsOf(behavior),
            ownerTimeZone: ownerTimeZoneOf(services),
            defaultQuietHours: behavior.quietHours,
            maxActiveScheduledTasks: behavior.maxActiveScheduledTasks,
            maxActiveAgentSchedules: behavior.maxActiveAgentSchedules,
            mcp: mcpServicesOf(run),
          },
          eventId
        );
      },
    },
  ],
};
