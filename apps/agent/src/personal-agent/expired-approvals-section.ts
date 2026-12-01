import { DateTime, Effect, Option } from "effect";

import { unansweredGateApprovalsExpiredIn } from "../approval/approval-expiry.ts";
import { makeProposalToolName } from "../approval/proposal-tool-names.ts";
import { Journal } from "../journal/journal.ts";
import type { OwnerTimeZone } from "../notes/recalled-note.ts";
import { ProactiveMessages } from "../proactive/proactive-messages.ts";
import { briefScheduleIdOf } from "../schedule/brief.ts";
import { Schedules } from "../schedule/schedules.ts";
import type { Period } from "../time/period.ts";
import { AgentStorage } from "./agent-storage.ts";
import { deliveryStateOf, mayHaveReachedOwner } from "./delivery.ts";
import type { ScheduleFiredEvent } from "./inbox.ts";
import { approvalItemLine } from "./open-items.ts";

export const expiredApprovalsRule = `These Approvals expired with no answer after the Brief before this one, so their changes did not run. Name each one in your message. When a change still fits, offer it again with ${makeProposalToolName}. Each line shows only the id, the tool, and the expiry time. When you cannot tell which change a line was, say that it expired and do not guess the change:`;

const periodSinceEarlierBrief = Effect.fnUntraced(
  function* periodSinceEarlierBrief({
    eventId,
    scheduleId,
  }: ScheduleFiredEvent) {
    const proactiveMessages = yield* ProactiveMessages;
    const plans = yield* proactiveMessages.plansOf(scheduleId);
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
    const briefId = yield* briefScheduleIdOf({
      schedules: yield* Schedules,
      journal: yield* Journal,
    });
    if (!Option.contains(briefId, event.scheduleId)) {
      return [];
    }
    const { database } = yield* AgentStorage;
    const expired = yield* unansweredGateApprovalsExpiredIn(
      database,
      yield* periodSinceEarlierBrief(event)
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
