import { Clock, Effect } from "effect";

import { BrowserEngine } from "../src/browser/browser-engine.ts";
import { verdictOfPage } from "./site-verdict.ts";
import type { SiteLine } from "./trial-contract.ts";

const visitor = { locale: "pl-PL", timeZone: "Europe/Warsaw" };

const secondsBetween = (startedAt: number, endedAt: number) =>
  Math.round((endedAt - startedAt) / 100) / 10;

export const lookAt = (url: string, screenshot: boolean) =>
  Effect.gen(function* lookAtEffect() {
    const engine = yield* BrowserEngine;
    const session = yield* engine.open(visitor, () => Effect.void);
    yield* session.run({ _tag: "Open", url });
    return {
      engine: engine.facts,
      look: yield* session.look({ screenshot }),
    };
  }).pipe(Effect.scoped);

export const visitSite = Effect.fnUntraced(function* visitSite(url: string) {
  const startedAt = yield* Clock.currentTimeMillis;
  const seen = yield* Effect.match(lookAt(url, true), {
    onSuccess: ({ look }) => ({
      ...verdictOfPage(look),
      ...(look.status === undefined ? {} : { status: look.status }),
      ...(look.screenshot === undefined ? {} : { screenshot: look.screenshot }),
    }),
    onFailure: ({ message }) => ({
      result: "failed" as const,
      reason: message,
    }),
  });
  return {
    url,
    ...seen,
    seconds: secondsBetween(startedAt, yield* Clock.currentTimeMillis),
  } satisfies SiteLine;
});
