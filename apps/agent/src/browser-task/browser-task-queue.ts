import {
  Context,
  Deferred,
  Effect,
  Layer,
  Option,
  Schedule,
  Semaphore,
} from "effect";
import type { Scope } from "effect";

import type { OpenPage } from "../browser/open-page.ts";
import type { HeldPage, IsWantedPage } from "./held-page.ts";

export interface OpenBrowser {
  readonly page: OpenPage;
  readonly doing: () => string;
}

export interface OpenBrowserOfJob extends OpenBrowser {
  readonly jobId: string;
}

const doingWhileHeld = {
  PreparedForm: "waiting for your tap",
  CodePage: "waiting for the code",
} as const satisfies Record<HeldPage["shows"]["_tag"], string>;

export type PageClose = "hold_ended" | "closed";

export interface PageToHold extends HeldPage {
  readonly holdMillis: number;
  readonly isJobRunning: Effect.Effect<boolean>;
  readonly whenClosed?: (why: PageClose) => Effect.Effect<void>;
}

export type StayAwake = () => Promise<() => void>;

const holdCheckInterval = "1 second";

const whileAwake =
  (stayAwake: StayAwake) =>
  <A>(work: Effect.Effect<A>) =>
    Effect.acquireUseRelease(
      Effect.promise(stayAwake).pipe(
        Effect.catchCause((cause) =>
          Effect.as(
            Effect.logWarning("A held page can end too early", cause),
            () => null
          )
        )
      ),
      () => work,
      (sleepAgain) => Effect.sync(sleepAgain)
    );

export class BrowserTaskQueue extends Context.Service<
  BrowserTaskQueue,
  {
    readonly turn: (
      isWanted: IsWantedPage
    ) => Effect.Effect<Option.Option<HeldPage>, never, Scope.Scope>;
    readonly closeUnlessHeld: (page: OpenPage) => Effect.Effect<void>;
    readonly hold: (entry: PageToHold) => Effect.Effect<void>;
    readonly untilEnded: Effect.Effect<void>;
    readonly endEveryTask: Effect.Effect<void>;
    readonly whileOpen: (
      browser: OpenBrowserOfJob
    ) => Effect.Effect<void, never, Scope.Scope>;
    readonly openBrowser: Effect.Effect<Option.Option<OpenBrowserOfJob>>;
    readonly showLive: (browser: OpenBrowserOfJob) => Effect.Effect<void>;
    readonly liveBrowser: Effect.Effect<Option.Option<OpenBrowserOfJob>>;
  }
>()("BrowserTaskQueue") {
  static readonly layer = (stayAwake: StayAwake) =>
    Layer.effect(
      BrowserTaskQueue,
      Effect.gen(function* makeBrowserTaskQueue() {
        const oneTask = yield* Semaphore.make(1);
        let open = Option.none<OpenBrowserOfJob>();
        let live = Option.none<OpenBrowserOfJob>();
        let end = yield* Deferred.make<undefined>();
        let endOfTurn = end;
        let held = Option.none<PageToHold>();

        const isLive = (page: OpenPage) =>
          Option.exists(live, (current) => current.page === page);

        const showLive = (browser: OpenBrowserOfJob) =>
          Effect.suspend(() => {
            const { page } = browser;
            const isNew = !isLive(page);
            live = Option.some(browser);
            return isNew
              ? page.beforeClose(
                  Effect.sync(() => {
                    if (isLive(page)) {
                      live = Option.none();
                    }
                  })
                )
              : Effect.void;
          });

        const takeHeld = Effect.sync(() => {
          const taken = held;
          held = Option.none();
          return taken;
        });

        const isStillHeld = (entry: PageToHold) =>
          Option.exists(held, (current) => current === entry);

        const closeHeld = (why: PageClose) =>
          Effect.flatMap(
            takeHeld,
            Option.match({
              onNone: () => Effect.void,
              onSome: ({ page, whenClosed }) =>
                whenClosed === undefined
                  ? page.close
                  : Effect.andThen(
                      page.close,
                      Effect.forkDetach(whenClosed(why))
                    ),
            })
          ).pipe(Effect.uninterruptible, Effect.asVoid);

        const closeUnlessHeld = (page: OpenPage) =>
          Effect.suspend(() =>
            Option.exists(held, (current) => current.page === page)
              ? Effect.void
              : page.close
          );

        const takeWanted = (isWanted: IsWantedPage) =>
          Effect.suspend(() =>
            Option.exists(held, isWanted)
              ? takeHeld
              : Effect.as(closeHeld("closed"), Option.none<HeldPage>())
          );

        const closeAfterHold = (entry: PageToHold) =>
          entry.isJobRunning.pipe(
            Effect.repeat({
              schedule: Schedule.spaced(holdCheckInterval),
              while: (isRunning) => isRunning && isStillHeld(entry),
            }),
            Effect.timeoutOption(entry.holdMillis),
            Effect.catchCause((cause) =>
              Effect.logWarning("The job of a held page was not read", cause)
            ),
            Effect.map((ended) =>
              ended !== undefined && Option.isNone(ended)
                ? ("hold_ended" as const)
                : ("closed" as const)
            ),
            Effect.flatMap((why) =>
              isStillHeld(entry) ? closeHeld(why) : Effect.void
            ),
            whileAwake(stayAwake)
          );

        return {
          turn: Effect.fnUntraced(function* turn(isWanted) {
            yield* Semaphore.takeScoped(oneTask, 1);
            endOfTurn = end;
            return yield* Effect.acquireRelease(
              takeWanted(isWanted),
              Option.match({
                onNone: () => Effect.void,
                onSome: ({ page }) => closeUnlessHeld(page),
              })
            );
          }),
          closeUnlessHeld,
          hold: (entry) =>
            Effect.suspend(() => {
              if (endOfTurn !== end) {
                return Effect.void;
              }
              held = Option.some(entry);
              const { jobId, page, shows } = entry;
              return showLive({
                jobId,
                page,
                doing: () => doingWhileHeld[shows._tag],
              }).pipe(
                Effect.andThen(Effect.forkDetach(closeAfterHold(entry))),
                Effect.asVoid
              );
            }).pipe(Effect.uninterruptible),
          untilEnded: Effect.suspend(() => Effect.asVoid(Deferred.await(end))),
          endEveryTask: Effect.suspend(() => {
            const ended = end;
            end = Deferred.makeUnsafe<undefined>();
            return Effect.andThen(
              Deferred.succeed(ended, undefined),
              closeHeld("closed")
            );
          }),
          whileOpen: (browser) =>
            Effect.acquireRelease(
              Effect.suspend(() => {
                open = Option.some(browser);
                return showLive(browser);
              }),
              () =>
                Effect.sync(() => {
                  open = Option.none();
                })
            ),
          openBrowser: Effect.sync(() => open),
          showLive,
          liveBrowser: Effect.sync(() => live),
        };
      })
    );
}
