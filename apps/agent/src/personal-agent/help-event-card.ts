import { Effect } from "effect";

import { approvalRequestOf } from "../approval/approval-request.ts";
import { draftApproval } from "../approval/draft-pending-approval.ts";
import { dropDraftsOf } from "../approval/pending-approvals.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { callMcpToolTool } from "../mcp/call-mcp-tool-tool.ts";
import { callMcpToolToolName } from "../mcp/mcp-tool-names.ts";
import type { TrustLevel } from "../notes/note.ts";
import type { HelpCalendarEvent } from "../quiet-look/help-calendar-event.ts";
import { agentToolServices } from "./agent-tool-services.ts";
import { sendWithApprovals } from "./delivery-send.ts";
import type { UndoPressedEvent } from "./inbox.ts";
import { mcpToolServicesOf } from "./mcp-tool-services-of.ts";

export const eventCardText = "This event is ready for your calendar:";

interface HelpEventCard {
  readonly behavior: BehaviorConfig;
  readonly event: UndoPressedEvent;
  readonly trustLevel: TrustLevel;
  readonly calendarEvent: HelpCalendarEvent;
}

const createEventInputOf = ({
  title,
  start,
  end,
  timeZone,
  location,
}: HelpCalendarEvent) => ({
  connection: "google_calendar",
  tool: "create_event",
  arguments: {
    summary: title,
    startTime: start,
    endTime: end,
    timeZone,
    ...(location === undefined ? {} : { location }),
  },
});

export const sendHelpEventCard = Effect.fnUntraced(function* sendHelpEventCard({
  behavior,
  event,
  trustLevel,
  calendarEvent,
}: HelpEventCard) {
  const { eventId } = event;
  const services = { ...(yield* agentToolServices), behavior };
  yield* dropDraftsOf(eventId);
  const drafted = yield* draftApproval(
    {
      turnEventId: eventId,
      trustLevel,
      sourceConnections: [],
      ownAccountsRead: [],
      isFoundUrl: () => false,
      ownerWords: undefined,
      tools: {
        [callMcpToolToolName]: callMcpToolTool(
          mcpToolServicesOf(services),
          eventId
        ),
      },
      expiryMillis: behavior.pendingApprovalExpiryMillis,
      origin: { _tag: "SideSessionRun", runEventId: eventId },
    },
    {
      callId: `add-event-${eventId}`,
      name: callMcpToolToolName,
      input: createEventInputOf(calendarEvent),
    }
  );
  if (drafted._tag === "Refused") {
    yield* Effect.logWarning("The card of a goal event was refused", {
      reason: drafted.reason,
    });
    return false;
  }
  const delivery = yield* sendWithApprovals({
    event,
    text: eventCardText,
    approvals: [approvalRequestOf(drafted.draft)],
    replyTo: event,
  });
  if (delivery._tag === "Failed") {
    yield* dropDraftsOf(eventId);
  }
  return true;
});
