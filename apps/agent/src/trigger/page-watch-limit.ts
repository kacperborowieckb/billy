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

export const hasPageWatchRoom = (
  triggers: Triggers["Service"],
  exceptWatchId?: string
) =>
  triggers.listWatches.pipe(
    Effect.map(
      (watches) =>
        watches.filter(
          (trigger) =>
            trigger.triggerId !== exceptWatchId && isActivePageWatch(trigger)
        ).length < maxActivePageWatches
    )
  );

export const ensurePageWatchRoom = Effect.fnUntraced(
  function* ensurePageWatchRoom(
    triggers: Triggers["Service"],
    watchId: string | undefined
  ) {
    if (!(yield* hasPageWatchRoom(triggers, watchId))) {
      return yield* new ToolFailed({ message: pageWatchLimitMessage });
    }
  }
);
