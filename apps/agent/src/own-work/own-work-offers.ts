import type { ModelMessage } from "ai";
import { Effect, Option } from "effect";

import { ownWorkOfferOf } from "../channels/undo-offer.ts";
import type { InboxEvent } from "../personal-agent/inbox.ts";
import { assistantPartsOf, isToolCall } from "../personal-agent/tool-steps.ts";
import { isSettingsCallOf } from "../settings/settings-names.ts";
import { ownWorkModeOfCommand } from "./own-work-request.ts";
import { ownWorkState } from "./own-work-state.ts";

const usedOwnWorkSetting = (steps: readonly ModelMessage[]) =>
  steps
    .flatMap((message) => assistantPartsOf(message).filter(isToolCall))
    .some((call) => isSettingsCallOf("own_work", call));

const isCommand = (event: InboxEvent) =>
  Option.isSome(ownWorkModeOfCommand(event));

export const ownWorkOffersOf = Effect.fnUntraced(function* ownWorkOffersOf(
  event: InboxEvent,
  steps: readonly ModelMessage[]
) {
  if (!isCommand(event) && !usedOwnWorkSetting(steps)) {
    return [];
  }
  const { mode } = yield* ownWorkState;
  return [
    ownWorkOfferOf(mode === "paused" ? "on" : "paused", crypto.randomUUID()),
  ];
});
