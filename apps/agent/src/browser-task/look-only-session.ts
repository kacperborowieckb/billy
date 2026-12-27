import { Effect } from "effect";

import type { BrowserSession, LookOptions } from "../browser/browser-engine.ts";
import type { BrowserFailed } from "../browser/browser-failed.ts";
import type { BrowserLook, PagePicture } from "../browser/browser-look.ts";
import type { BrowserStep } from "../browser/browser-step.ts";
import { classOfStep } from "./step-class.ts";
import type { CommitReason } from "./step-class.ts";

export type StepRun =
  | { readonly _tag: "Ran" }
  | { readonly _tag: "Refused"; readonly reason: CommitReason };

export interface LookOnlySession {
  readonly look: (
    options: LookOptions
  ) => Effect.Effect<BrowserLook, BrowserFailed>;
  readonly picture: Effect.Effect<PagePicture, BrowserFailed>;
  readonly run: (
    step: BrowserStep,
    modelSaysItSends?: boolean
  ) => Effect.Effect<StepRun, BrowserFailed>;
}

export const lookOnlySessionOf = (session: BrowserSession): LookOnlySession => {
  let lastLook: Pick<BrowserLook, "elements"> = { elements: [] };
  return {
    look: (options) =>
      session.look(options).pipe(
        Effect.tap((look) =>
          Effect.sync(() => {
            lastLook = look;
          })
        )
      ),
    picture: session.picture,
    run: (step, modelSaysItSends) =>
      Effect.suspend((): Effect.Effect<StepRun, BrowserFailed> => {
        const stepClass = classOfStep(step, lastLook, modelSaysItSends);
        return stepClass._tag === "Commit"
          ? Effect.succeed({ _tag: "Refused", reason: stepClass.reason })
          : session.run(step).pipe(Effect.as({ _tag: "Ran" } as const));
      }),
  };
};
