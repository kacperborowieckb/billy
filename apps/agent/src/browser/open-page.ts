import { Effect, Exit, Scope } from "effect";

import type {
  BrowserEngine,
  BrowserSession,
  BrowserVisitor,
  RecordMachineTime,
} from "./browser-engine.ts";

export interface OpenPage {
  readonly visitor: BrowserVisitor;
  readonly session: BrowserSession;
  readonly close: Effect.Effect<void>;
  readonly beforeClose: (work: Effect.Effect<void>) => Effect.Effect<void>;
}

export interface PageRequest {
  readonly visitor: BrowserVisitor;
  readonly recordMachineTime: RecordMachineTime;
  readonly endOfUse: (page: OpenPage) => Effect.Effect<void>;
}

export const openPage = (
  engine: Pick<BrowserEngine["Service"], "open">,
  { visitor, recordMachineTime, endOfUse }: PageRequest
) =>
  Effect.uninterruptibleMask((restore) =>
    Effect.gen(function* openPageEffect() {
      const scope = yield* Scope.make();
      const close = Scope.close(scope, Exit.void);
      let end = close;
      yield* Effect.addFinalizer(() => end);
      const session = yield* restore(
        engine.open(visitor, recordMachineTime).pipe(Scope.provide(scope))
      );
      const page: OpenPage = {
        visitor,
        session,
        close,
        beforeClose: (work) => Scope.addFinalizer(scope, work),
      };
      end = endOfUse(page);
      return page;
    })
  );
