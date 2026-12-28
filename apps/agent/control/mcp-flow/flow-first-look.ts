import { Effect } from "effect";

import { fakeFirstLookReport } from "./fake-first-look.ts";
import { expectText } from "./flow-checks.ts";
import type { FlowOwner } from "./flow-owner.ts";

export const expectFirstLook = Effect.fnUntraced(function* expectFirstLook(
  owner: FlowOwner
) {
  yield* expectText(
    "first look",
    yield* owner.nextMessage("first look"),
    fakeFirstLookReport
  );
});
