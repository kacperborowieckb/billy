import { Effect } from "effect";

import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { isPageWatchRead } from "./trigger-read.ts";
import { maxActivePageWatches } from "./trigger-values.ts";
import type { StoredTrigger, Triggers } from "./triggers.ts";

export const pageWatchLimitMessage = `The Owner already has ${maxActivePageWatches} active page watches, the most that Billy keeps, so nothing is watched and nothing changed. Tell the Owner to stop or pause a page watch first.`;

export const isActivePageWatch = (trigger: StoredTrigger) =>
  trigger.state === "active" &&
  trigger.read !== undefined &&
  isPageWatchRead(trigger.read);

export const ensurePageWatchRoom = Effect.fnUntraced(
  function* ensurePageWatchRoom(
    triggers: Triggers["Service"],
    watchId: string | undefined
  ) {
    const active = (yield* triggers.listWatches).filter(
      (trigger) => trigger.triggerId !== watchId && isActivePageWatch(trigger)
    );
    if (active.length >= maxActivePageWatches) {
      return yield* new ToolFailed({ message: pageWatchLimitMessage });
    }
  }
);
