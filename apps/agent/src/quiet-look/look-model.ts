import type { DateTime } from "effect";
import { Effect } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { closingObjectOf } from "../model-gateway/closing-object.ts";
import type { ScheduleFiredEvent } from "../personal-agent/inbox.ts";
import { selfStartedReplyOf } from "../personal-agent/self-started-call.ts";
import type {
  SelfStartedBudgetCheck,
  SelfStartedRequest,
} from "../personal-agent/self-started-call.ts";

export interface QuietLookRun {
  readonly behavior: BehaviorConfig;
  readonly event: Pick<ScheduleFiredEvent, "eventId">;
  readonly timeZone: DateTime.TimeZone.Named;
  readonly budgetCheck?: SelfStartedBudgetCheck;
}

export const askModel = (
  { behavior, event, budgetCheck }: QuietLookRun,
  request: Omit<SelfStartedRequest, "task">
) =>
  selfStartedReplyOf(
    {
      behavior,
      eventId: event.eventId,
      name: "Quiet Look",
      ...(budgetCheck === undefined ? {} : { budgetCheck }),
    },
    { ...request, task: "quiet_look" }
  );

export const askWithoutTools = (
  run: QuietLookRun,
  system: string,
  request: string
) =>
  askModel(run, {
    system,
    messages: [{ role: "user", content: request }],
    stepLimit: 1,
  }).pipe(Effect.map(({ text }) => closingObjectOf(text)));
