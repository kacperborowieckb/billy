import { Effect } from "effect";

import { SetupFailed } from "./setup-failed.ts";
import { commandsOf } from "./setup-texts.ts";

const withNextStep =
  (instance: string) =>
  ({ message }: { readonly message: string }) =>
    Effect.fail(
      new SetupFailed({
        message: `${message}\nThen run ${commandsOf(instance).setup} again. It goes on from here.`,
      })
    );

export const cloudflareFailuresWithNextStep = (instance: string) => ({
  CloudflareNotReached: withNextStep(instance),
  CloudflareRefused: withNextStep(instance),
});
