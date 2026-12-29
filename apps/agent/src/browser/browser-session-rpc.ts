import { Effect } from "effect";

import type {
  BrowserSession,
  LookOptions,
  NextPicture,
  WatchedPicture,
} from "./browser-engine.ts";
import { BrowserFailed, browserFailedOf } from "./browser-failed.ts";
import type { BrowserFailureReason } from "./browser-failed.ts";
import type { BrowserLook, PagePicture } from "./browser-look.ts";
import type { BrowserStep } from "./browser-step.ts";
import type { SendClick, SendReport, ValueHold } from "./send-click.ts";

export type BrowserAnswer<Value> =
  | { readonly _tag: "Answered"; readonly value: Value }
  | {
      readonly _tag: "Failed";
      readonly reason: BrowserFailureReason;
      readonly detail: string;
      readonly url?: string;
    };

export interface BrowserSessionRpc {
  readonly look: (options: LookOptions) => Promise<BrowserAnswer<BrowserLook>>;
  readonly picture: () => Promise<BrowserAnswer<PagePicture>>;
  readonly nextPicture: (
    next: NextPicture
  ) => Promise<BrowserAnswer<WatchedPicture | null>>;
  readonly run: (step: BrowserStep) => Promise<BrowserAnswer<null>>;
  readonly holdValues: (hold: ValueHold) => Promise<BrowserAnswer<null>>;
  readonly send: (click: SendClick) => Promise<BrowserAnswer<SendReport>>;
}

export const browserAnswerOf = async <Value>(
  work: () => Promise<Value>,
  otherwise: BrowserFailureReason = "command_refused"
): Promise<BrowserAnswer<Value>> => {
  try {
    return { _tag: "Answered", value: await work() };
  } catch (error) {
    const { reason, detail, url } = browserFailedOf(error, otherwise);
    return {
      _tag: "Failed",
      reason,
      detail,
      ...(url === undefined ? {} : { url }),
    };
  }
};

export const valueOfAnswer = <Value>(answer: BrowserAnswer<Value>) => {
  if (answer._tag === "Failed") {
    const { _tag, ...failure } = answer;
    throw new BrowserFailed(failure);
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
  picture: askedOf(() => session.picture()),
  nextPicture: (next) => askedOf(() => session.nextPicture(next)),
  run: (step) => Effect.asVoid(askedOf(() => session.run(step))),
  holdValues: (hold) => Effect.asVoid(askedOf(() => session.holdValues(hold))),
  send: (click) => askedOf(() => session.send(click)),
});
