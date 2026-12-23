import { Clock, Data, Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { ModelGateway } from "../model-gateway/model-gateway.ts";
import type { ModelRequest } from "../model-gateway/model-gateway.ts";
import { runHoldOf } from "../own-work/held-run.ts";
import { AnswerCutOff } from "./answer-cut-off.ts";
import { burstWaitOf } from "./burst-wait.ts";
import { Inbox } from "./inbox.ts";
import { reachedCostLimit } from "./owner-cost-limit-gate.ts";
import { unlessBurstBecomesDue } from "./owner-goes-first.ts";
import { selfStartedBudgetToday } from "./self-started-budget.ts";

export class SelfStartedCallEnded extends Data.TaggedError(
  "SelfStartedCallEnded"
)<{
  readonly result: "cost_budget" | "cost_limit" | "stopped";
}> {}

export type SelfStartedBudgetCheck = "before_call" | "passed_at_start";

export interface SelfStartedWork {
  readonly behavior: BehaviorConfig;
  readonly eventId: string;
  readonly name: string;
  readonly budgetCheck?: SelfStartedBudgetCheck;
}

export type SelfStartedRequest = Pick<
  ModelRequest,
  "messages" | "stepLimit" | "system" | "task" | "toolHost"
> & { readonly deadlineAtMillis?: number };

export const selfStartedReplyOf = Effect.fnUntraced(
  function* selfStartedReplyOf(
    { behavior, eventId, name, budgetCheck = "before_call" }: SelfStartedWork,
    request: SelfStartedRequest
  ) {
    const inbox = yield* Inbox;
    const hold = yield* runHoldOf("billy");
    const mustStop = Effect.all([
      inbox.burstIsDue(burstWaitOf(behavior)),
      hold.isHeld,
    ]).pipe(Effect.map(([burstIsDue, held]) => burstIsDue || held));
    if ((yield* reachedCostLimit(behavior)) !== undefined) {
      return yield* new SelfStartedCallEnded({ result: "cost_limit" });
    }
    if (
      budgetCheck === "before_call" &&
      (yield* selfStartedBudgetToday(behavior)).isReached
    ) {
      return yield* new SelfStartedCallEnded({ result: "cost_budget" });
    }
    if (yield* mustStop) {
      return yield* new SelfStartedCallEnded({ result: "stopped" });
    }
    const gateway = yield* ModelGateway;
    const startedAt = yield* Clock.currentTimeMillis;
    const reply = yield* unlessBurstBecomesDue(
      behavior,
      name,
      gateway.generate({
        deadlineAtMillis: startedAt + behavior.turnTimeLimitMillis,
        ...request,
        ...(request.toolHost === undefined
          ? {}
          : { toolHost: hold.guarded(request.toolHost) }),
        eventId,
      })
    );
    if (Option.isSome(reply) && reply.value.reachedOutputLimit) {
      return yield* new AnswerCutOff();
    }
    if (Option.isNone(reply) || (yield* mustStop)) {
      return yield* new SelfStartedCallEnded({ result: "stopped" });
    }
    return reply.value;
  }
);
