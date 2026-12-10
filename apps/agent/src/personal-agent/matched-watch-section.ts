import { Effect } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { checkWokenTriggersWithoutFailing } from "../trigger/trigger-checks.ts";
import { matchedWatchMarker } from "../trigger/trigger-values.ts";
import { Triggers } from "../trigger/triggers.ts";
import type { StoredTrigger } from "../trigger/triggers.ts";
import { labelForModel, whenForModel } from "../trigger/watch-listing.ts";
import type { Burst } from "./burst.ts";

const matchedWatchRule =
  "Each of these watches sends its own message after your reply, and that message makes the offer or does the follow-up that the Owner asked the watch for. Do not offer, draft, or do that follow-up in your reply, also when the earlier chat asks for it. Answer the rest of the message as usual. Do the follow-up only when this message itself asks you for it.";

const watchLine = (watch: StoredTrigger) =>
  `- Watch ${watch.triggerId} "${labelForModel(watch)}": tell the Owner when ${whenForModel(watch)}`;

export const matchedWatchSection = Effect.fnUntraced(
  function* matchedWatchSection(behavior: BehaviorConfig, burst: Burst) {
    const fileIds = burst.flatMap(({ file }) =>
      file === undefined ? [] : [file.fileId]
    );
    if (fileIds.length === 0) {
      return [];
    }
    yield* checkWokenTriggersWithoutFailing(behavior);
    const watches = yield* (yield* Triggers).watchesFiredOn(fileIds);
    return watches.length === 0
      ? []
      : [
          [
            `${matchedWatchMarker} ${matchedWatchRule}`,
            ...watches.map(watchLine),
          ].join("\n"),
        ];
  }
);
