import { Effect } from "effect";

import { fakeZonePrefix } from "../fake-time-zone.ts";
import type { FlowRun } from "./flow-run.ts";

export const setTimeZone = Effect.fnUntraced(function* setTimeZone({
  owner,
}: FlowRun) {
  yield* owner.say(`${fakeZonePrefix}Europe/Warsaw`);
  yield* owner.nextMessage("time zone reply");
});
