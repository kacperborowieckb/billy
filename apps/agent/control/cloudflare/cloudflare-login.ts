import { Console, Duration, Effect, Option, Redacted, Schema } from "effect";
import { ChildProcessSpawner } from "effect/process";

import {
  readWranglerOutput,
  runWranglerAttached,
  withoutSecretsInLogs,
} from "../wrangler.ts";
import type { LoginToken } from "./cloudflare-api.ts";
import { CloudflareLoginFailed } from "./cloudflare-login-failed.ts";

const tokenLifetime = Duration.minutes(1);

const TokenSchema = Schema.fromJsonString(
  Schema.Struct({
    type: Schema.Literals(["oauth", "api_token"]),
    token: Schema.String,
  })
);

const readToken = Effect.fnUntraced(function* readToken() {
  const output = yield* readWranglerOutput(
    ["auth", "token", "--json"],
    withoutSecretsInLogs
  );
  const { token } = yield* Schema.decodeUnknownEffect(TokenSchema)(output).pipe(
    Effect.mapError(
      () =>
        new CloudflareLoginFailed({
          message:
            "Wrangler gave no login that Billy can use. If CLOUDFLARE_API_KEY is set, unset it and run the command again.",
        })
    )
  );
  return Redacted.make(token);
});

const notLoggedIn = () =>
  new CloudflareLoginFailed({
    message: "You are not logged in to Cloudflare. Run the command again.",
  });

export const logInToCloudflare = Effect.gen(function* logInToCloudflare() {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const currentToken: LoginToken = readToken().pipe(
    Effect.catchTag("WranglerFailed", () => Effect.fail(notLoggedIn())),
    Effect.catchTag("PlatformError", () => Effect.fail(notLoggedIn())),
    Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner)
  );
  const hasLogin = yield* readToken().pipe(
    Effect.asSome,
    Effect.catchTag("WranglerFailed", () => Effect.succeedNone)
  );
  if (Option.isNone(hasLogin)) {
    yield* Console.log("Log in to Cloudflare in the browser.");
    yield* runWranglerAttached(["login"], withoutSecretsInLogs).pipe(
      Effect.catchTag("WranglerFailed", () =>
        Effect.fail(
          new CloudflareLoginFailed({
            message:
              "The login at Cloudflare did not finish. Run the command again.",
          })
        )
      )
    );
  }
  const token: LoginToken = yield* Effect.cachedWithTTL(
    currentToken,
    tokenLifetime
  );
  return token;
});
