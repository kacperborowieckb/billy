import { Effect } from "effect";

import { Journal } from "../journal/journal.ts";
import { isRunHeld } from "../own-work/own-work-state.ts";
import type { WakeReason } from "../wake-reason/wake-reason-values.ts";
import { deliveryStateOfEntries } from "./delivery.ts";
import type { DeliveryState } from "./delivery.ts";
import type { ModelTurnResult } from "./model-turn-result.ts";
import type {
  proactiveFoldReasons,
  proactiveHoldReasons,
} from "./storage-values.ts";

const reasonOfTurnResult = {
  Sent: "work_done",
  Silent: "nothing_useful",
  Failed: "failed",
  SendFailed: "failed",
  Superseded: "owner_first",
  Held: "paused",
} satisfies Record<ModelTurnResult["_tag"], WakeReason>;

export const wakeReasonOfTurn = ({ _tag }: ModelTurnResult): WakeReason =>
  reasonOfTurnResult[_tag];

export const wakeReasonOfFold = {
  muted: "muted",
  message_budget: "message_limit",
  cost_budget: "budget",
  token_budget: "budget",
  brief_soon: "joined_brief",
} satisfies Record<(typeof proactiveFoldReasons)[number], WakeReason>;

export const wakeReasonOfHold = {
  quiet_hours: "quiet_hours",
} satisfies Record<(typeof proactiveHoldReasons)[number], WakeReason>;

export const wakeReasonOfStop = isRunHeld("billy").pipe(
  Effect.map((held): WakeReason => (held ? "paused" : "owner_first"))
);

const reasonOfDelivery = {
  Unsent: "failed",
  Sent: "work_done",
  Silent: "nothing_useful",
  ReactionUnconfirmed: "work_done",
  Unconfirmed: "failed",
  SendFailed: "failed",
  SendFailureRecorded: "failed",
  FailedNoticePending: "failed",
  FailedNoticeSent: "failed",
  FailedNoticeRefused: "failed",
  FailedNoticeUnconfirmed: "failed",
} satisfies Record<DeliveryState["_tag"], WakeReason>;

export const wakeReasonOfSettledRun = Effect.fnUntraced(
  function* wakeReasonOfSettledRun(eventId: string) {
    const entries = yield* (yield* Journal).readForEvent(eventId);
    const tags = new Set(entries.map(({ record }) => record._tag));
    if (tags.has("OwnerCostLimitReached")) {
      return "cost_limit" as const;
    }
    if (tags.has("ScheduledTaskSkipped")) {
      return "budget" as const;
    }
    return reasonOfDelivery[deliveryStateOfEntries(entries)._tag];
  }
);
