import { Effect } from "effect";

import type { Release } from "./release.ts";
import { SetupFailed } from "./setup-failed.ts";
import type { SetupQuestions } from "./setup-questions.ts";
import { olderCloneText, unknownVersionText } from "./setup-texts.ts";

export const stopWhenCloneIsOlder = Effect.fnUntraced(
  function* stopWhenCloneIsOlder(
    release: Release,
    runningCommit: string,
    {
      instance,
      confirmUnknownVersion,
    }: { readonly instance: string } & Pick<
      SetupQuestions,
      "confirmUnknownVersion"
    >
  ) {
    if (runningCommit === "") {
      return;
    }
    const age = release.ageComparedTo(runningCommit);
    if (age === "older") {
      return yield* new SetupFailed({
        message: olderCloneText(instance, runningCommit),
      });
    }
    if (age === "unknown" && !(yield* confirmUnknownVersion(runningCommit))) {
      return yield* new SetupFailed({ message: unknownVersionText(instance) });
    }
  }
);
