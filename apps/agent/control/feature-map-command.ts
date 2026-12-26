import { Console, Effect } from "effect";
import { Command, Flag } from "effect/cli";

import { exitWithFailureWhen } from "./exit-code.ts";
import {
  featureMapIsCurrent,
  featureMapPath,
  writeFeatureMap,
} from "./feature-map.ts";

export const map = Command.make(
  "map",
  {
    check: Flag.Boolean("check").pipe(
      Flag.withDescription("Fail when the Feature Map is out of date"),
      Flag.withDefault(false)
    ),
  },
  ({ check }) =>
    Effect.gen(function* mapCommand() {
      if (!check) {
        yield* Effect.sync(writeFeatureMap);
        yield* Console.log(`Wrote ${featureMapPath}`);
        return;
      }
      const current = yield* Effect.sync(featureMapIsCurrent);
      yield* Console.log(
        current
          ? "The Feature Map is current."
          : "The Feature Map is out of date. Run pnpm control map."
      );
      yield* exitWithFailureWhen(!current);
    })
).pipe(
  Command.withDescription(
    "Generate the Feature Map of the Edge routes in docs/verification/agent-feature-map.md, or check it with --check."
  )
);
