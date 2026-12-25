import { DateTime, Effect, Option } from "effect";

import { unansweredApprovalsExpiredIn } from "../approval/approval-expiry.ts";
import { makeProposalToolName } from "../approval/proposal-tool-names.ts";
import { Journal } from "../journal/journal.ts";
import type { OwnerTimeZone } from "../notes/recalled-note.ts";
import { ProactiveMessages } from "../proactive/proactive-messages.ts";
import { everyBriefScheduleIdOf } from "../schedule/brief.ts";
import type { Period } from "../time/period.ts";
import { AgentStorage } from "./agent-storage.ts";
import { deliveryStateOf, mayHaveReachedOwner } from "./delivery.ts";
import type { ScheduleFiredEvent } from "./inbox.ts";
import { approvalItemLine } from "./open-items.ts";

export const expiredApprovalsRule = `These Approvals and Proposals expired with no answer after the Brief before this one, so their changes did not run. Name each one in your message. When a change still fits, offer it again with ${makeProposalToolName}. Each line shows only the id, the tool, and the expiry time. When you cannot tell which change a line was, say that it expired and do not guess the change:`;

const periodSinceEarlierBrief = Effect.fnUntraced(
  function* periodSinceEarlierBrief(
    eventId: string,
    briefIds: ReadonlySet<string>
  ) {
    const proactiveMessages = yield* ProactiveMessages;
    const plans = yield* proactiveMessages.plansOf(briefIds);
    const earlier = yield* Effect.findFirst(plans, (plan) =>
      deliveryStateOf(plan.eventId).pipe(Effect.map(mayHaveReachedOwner))
    );
    const current = plans.find((plan) => plan.eventId === eventId);
    if (current === undefined) {
      return yield* Effect.die(
        new Error(`No Proactive Message is planned for ${eventId}`)
      );
    }
    return {
      after: earlier.pipe(
        Option.map(({ plannedAt }) => DateTime.makeUnsafe(plannedAt))
      ),
      upTo: DateTime.makeUnsafe(current.plannedAt),
    } satisfies Period;
  }
);

export const expiredApprovalsSection = Effect.fnUntraced(
  function* expiredApprovalsSection(
    event: ScheduleFiredEvent,
    timeZone: OwnerTimeZone
  ) {
    const briefIds = yield* everyBriefScheduleIdOf({
      journal: yield* Journal,
    });
    if (!briefIds.has(event.scheduleId)) {
      return [];
    }
    const { database } = yield* AgentStorage;
    const expired = yield* unansweredApprovalsExpiredIn(
      database,
      yield* periodSinceEarlierBrief(event.eventId, briefIds)
    );
    return expired.length === 0
      ? []
      : [
          [
            expiredApprovalsRule,
            ...expired.map((approval) =>
              approvalItemLine(approval, "expired", timeZone)
            ),
          ].join("\n"),
        ];
  }
);
