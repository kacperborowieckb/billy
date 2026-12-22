import { Effect } from "effect";

import type { BrowserSession, LookOptions } from "./browser-engine.ts";
import { BrowserFailed, browserFailedOf } from "./browser-failed.ts";
import type { BrowserFailureReason } from "./browser-failed.ts";
import type { BrowserLook } from "./browser-look.ts";
import type { BrowserStep } from "./browser-step.ts";

export type BrowserAnswer<Value> =
  | { readonly _tag: "Answered"; readonly value: Value }
  | {
      readonly _tag: "Failed";
      readonly reason: BrowserFailureReason;
      readonly detail: string;
    };

export interface BrowserSessionRpc {
  readonly look: (options: LookOptions) => Promise<BrowserAnswer<BrowserLook>>;
  readonly run: (step: BrowserStep) => Promise<BrowserAnswer<null>>;
}

export const browserAnswerOf = async <Value>(
  work: () => Promise<Value>,
  otherwise: BrowserFailureReason = "command_refused"
): Promise<BrowserAnswer<Value>> => {
  try {
    return { _tag: "Answered", value: await work() };
  } catch (error) {
    const { reason, detail } = browserFailedOf(error, otherwise);
    return { _tag: "Failed", reason, detail };
  }
};

export const valueOfAnswer = <Value>(answer: BrowserAnswer<Value>) => {
  if (answer._tag === "Failed") {
    const { reason, detail } = answer;
    throw new BrowserFailed({ reason, detail });
  }
  return answer.value;
};

const askedOf = <Value>(ask: () => Promise<BrowserAnswer<Value>>) =>
  Effect.tryPromise({
    try: async () => valueOfAnswer(await ask()),
    catch: (error) => browserFailedOf(error, "connection_dropped"),
  });

export const browserSessionOf = (
  session: BrowserSessionRpc
): BrowserSession => ({
  look: (options) => askedOf(() => session.look(options)),
  run: (step) => Effect.asVoid(askedOf(() => session.run(step))),
});
