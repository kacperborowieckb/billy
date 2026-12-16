import { DateTime, Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { GoalPlans } from "../goal-plan/goal-plans.ts";
import { mayUseWebSearch } from "../goal-plan/goal-web-search.ts";
import { dropWatchSuggestion } from "../goal-watch/goal-watch-rows.ts";
import {
  isSuggestionExpired,
  proposedTriggerOf,
} from "../goal-watch/open-suggestion.ts";
import type { GoalHelp } from "../quiet-look/goal-help.ts";
import { hasPageWatchRoom } from "../trigger/page-watch-limit.ts";
import { watchCardOf } from "../trigger/trigger-card.ts";
import { endDayText, watchStartedText } from "../trigger/trigger-text.ts";
import { maxActivePageWatches } from "../trigger/trigger-values.ts";
import { Triggers } from "../trigger/triggers.ts";
import type { StoredTrigger } from "../trigger/triggers.ts";
import { AgentStorage } from "./agent-storage.ts";
import { agentToolServices } from "./agent-tool-services.ts";
import { triggerToolServicesOf } from "./triggers-tool-of.ts";

export const startedWatchPressNotice = "I watch it now";

export const refusedWatchPressNotice = "OK, I do not watch it";

export const closedWatchPressNotice =
  "This suggestion is no longer open, so nothing is watched";

export const fullWatchPressNotice = `You already have ${maxActivePageWatches} page watches. Stop one, then tap Start again.`;

const goalAllowsWatch = ({ goalPlanId }: GoalHelp) =>
  GoalPlans.pipe(
    Effect.flatMap((plans) => plans.byId(goalPlanId)),
    Effect.map(
      Option.exists(
        ({ state, webSearch }) =>
          state === "active" && mayUseWebSearch(webSearch)
      )
    )
  );

export const openSuggestionOf = Effect.fnUntraced(function* openSuggestionOf(
  behavior: BehaviorConfig,
  help: GoalHelp
) {
  const trigger = yield* proposedTriggerOf(help);
  if (
    help.answer === undefined &&
    !isSuggestionExpired(help, behavior, yield* DateTime.now) &&
    (yield* goalAllowsWatch(help))
  ) {
    return trigger;
  }
  yield* dropWatchSuggestion((yield* AgentStorage).database, help);
  return Option.none<StoredTrigger>();
});

export type StartedSuggestion =
  | { readonly _tag: "Started"; readonly trigger: StoredTrigger }
  | { readonly _tag: "NotStarted"; readonly notice: string };

export const startSuggestedWatch = Effect.fnUntraced(
  function* startSuggestedWatch(behavior: BehaviorConfig, help: GoalHelp) {
    const triggers = yield* Triggers;
    const trigger = yield* openSuggestionOf(behavior, help);
    if (Option.isNone(trigger)) {
      return {
        _tag: "NotStarted",
        notice: closedWatchPressNotice,
      } satisfies StartedSuggestion;
    }
    if (!(yield* hasPageWatchRoom(triggers))) {
      return {
        _tag: "NotStarted",
        notice: fullWatchPressNotice,
      } satisfies StartedSuggestion;
    }
    yield* triggers.activate(trigger.value, help.trustLevel);
    return {
      _tag: "Started",
      trigger: trigger.value,
    } satisfies StartedSuggestion;
  }
);

const watchServicesOf = (behavior: BehaviorConfig) =>
  agentToolServices.pipe(
    Effect.map((services) => triggerToolServicesOf({ ...services, behavior }))
  );

export const suggestedWatchDetails = Effect.fnUntraced(
  function* suggestedWatchDetails(
    behavior: BehaviorConfig,
    trigger: StoredTrigger
  ) {
    const services = yield* watchServicesOf(behavior);
    const card = yield* watchCardOf(services, {
      kind: "set_up",
      next: trigger,
    });
    return services.redactor.redact(`${card.line}\n${card.details}`);
  }
);

export const suggestedWatchStarted = Effect.fnUntraced(
  function* suggestedWatchStarted(
    behavior: BehaviorConfig,
    trigger: StoredTrigger
  ) {
    const { condition } = yield* watchServicesOf(behavior);
    return watchStartedText(
      trigger.label,
      endDayText(trigger, yield* condition.timeZone)
    );
  }
);
