import { Clock, Effect, Option } from "effect";
import type { Scope } from "effect";

import type { BrowserEngine } from "../browser/browser-engine.ts";
import type { BrowserFailed } from "../browser/browser-failed.ts";
import type { BrowserLook } from "../browser/browser-look.ts";
import { isOnExcludedSite } from "../browser/excluded-sites.ts";
import { openPage } from "../browser/open-page.ts";
import type { OpenPage } from "../browser/open-page.ts";
import type { BrowserMove, NextMove } from "./browser-moves.ts";
import {
  beforeDeadline,
  moveOfRunningJob,
  taskTurn,
  untilStopped,
} from "./browser-task-control.ts";
import type {
  BrowserTaskControl,
  BrowserTaskNotStarted,
} from "./browser-task-control.ts";
import {
  blockedEnd,
  failedEnd,
  pageOf,
  withoutSiteTextWhenUnread,
} from "./browser-task-end.ts";
import type {
  BrowserTaskGoal,
  BrowserTaskView,
} from "./browser-task-prompt.ts";
import type {
  BrowserTaskEnd,
  BrowserTaskFailureReason,
  BrowserTaskResult,
} from "./browser-task-result.ts";
import {
  endOfBlockIn,
  lookAgain,
  lookNow,
  newTaskState,
} from "./browser-task-state.ts";
import type { TaskState } from "./browser-task-state.ts";
import { handOver, prepare } from "./form-errand.ts";
import {
  closestAnswerOf,
  quotesWithoutMarks,
  refusalOfFound,
} from "./found-answer.ts";
import type { FormOnPage, HeldPage } from "./held-page.ts";
import { lookOnlySessionOf } from "./look-only-session.ts";
import { pageProblemOf } from "./page-problem.ts";
import { runNotedStep, runStep } from "./run-step.ts";
import { notKeptNote } from "./shown-pages.ts";
import type { ShowPage } from "./shown-pages.ts";
import { pageWaitsForData } from "./stopped-send.ts";
import { takeOverPage } from "./take-over-page.ts";

export interface BrowserTaskLimits {
  readonly maxMovesWithNothingNew: number;
  readonly deadlineAtMillis: number;
  readonly latePageWaitMillis: number;
}

export interface BrowserTaskRequest {
  readonly task: BrowserTaskGoal;
  readonly knownUrls: readonly string[];
  readonly startsWithSiteText: boolean;
  readonly limits: BrowserTaskLimits;
  readonly engine: BrowserEngine["Service"];
  readonly control: BrowserTaskControl;
  readonly showPage: ShowPage;
  readonly nextMove: NextMove<BrowserTaskView, BrowserTaskFailureReason>;
}

type FinishMove = Extract<BrowserMove, { readonly _tag: "Finish" }>;

const noMoveNote =
  "Your last answer was not a valid tool call, so nothing happened.";

const reconnectedNote =
  "The connection to the browser dropped. A new browser opened the last page again. Typed text, chosen options, and cookies are gone.";

const problemOfUnfinished = (
  { isUnreachable }: TaskState,
  look: BrowserLook
): BrowserTaskFailureReason | undefined => {
  if (isUnreachable) {
    return "page_unreachable";
  }
  return pageProblemOf(look) === "page_error" ? "page_error" : undefined;
};

const finish = Effect.fnUntraced(function* finish(
  state: TaskState,
  task: BrowserTaskGoal,
  move: FinishMove
): Effect.fn.Return<BrowserTaskEnd | undefined, BrowserFailed> {
  const { result, quotes, answer, show } = move;
  if (state.look === undefined) {
    state.history.push("finish - refused: no page is open yet.");
    return undefined;
  }
  const look = yield* lookAgain(state, true);
  const blocked = yield* endOfBlockIn(state, look);
  if (blocked !== undefined) {
    return blocked;
  }
  const { url, screenshot } = look;
  const isNewPicture =
    screenshot !== undefined && state.shown.takes(look, { url, screenshot });
  const newPicture =
    show !== undefined && isNewPicture
      ? { url, screenshot, comment: show }
      : undefined;
  const page = {
    ...pageOf(look),
    ...(newPicture === undefined ? {} : { comment: newPicture.comment }),
  };
  if (result !== "found") {
    const problem = problemOfUnfinished(state, look);
    if (problem !== undefined) {
      return failedEnd(problem, state);
    }
    if (
      pageWaitsForData(state.stoppedSend) ||
      (result === "blocked" && state.stoppedSend !== undefined)
    ) {
      return { outcome: "needs_owner", reason: "sending_stopped", page };
    }
    return result === "blocked"
      ? blockedEnd("block_page", page)
      : { outcome: result, page, ...closestAnswerOf(task, look, move) };
  }
  const found = {
    quotes: quotesWithoutMarks(look, quotes),
    ...(answer === undefined || quotes.length === 0 ? {} : { answer }),
  };
  const refusal = refusalOfFound(task, look, {
    ...found,
    hasPicture: newPicture !== undefined || state.shown.lines.length > 0,
  });
  if (refusal !== undefined) {
    state.history.push(`finish - refused: ${refusal}`);
    return undefined;
  }
  if (newPicture !== undefined) {
    yield* state.shown.show(look, newPicture);
  }
  if (quotes.length === 0 && state.shown.lines.length === 0) {
    state.history.push(notKeptNote);
    return undefined;
  }
  return { outcome: "found", page: pageOf(look), ...found };
});

const runMove = (
  state: TaskState,
  task: BrowserTaskGoal,
  move: Option.Option<BrowserMove>
) =>
  Option.match(move, {
    onNone: () =>
      Effect.sync((): BrowserTaskEnd | undefined => {
        state.history.push(noMoveNote);
        return undefined;
      }),
    onSome: (found) => {
      switch (found._tag) {
        case "Finish": {
          return finish(state, task, found);
        }
        case "PrepareForm": {
          return prepare(
            state,
            {
              errand: task.form ?? {},
              locale: task.locale,
              timeZone: task.timeZone,
            },
            found
          );
        }
        case "HandOver": {
          return handOver(state, found);
        }
        case "Step": {
          return runNotedStep(state, found, task.form !== undefined);
        }
        default: {
          return found satisfies never;
        }
      }
    },
  });

const openFirstPage = Effect.fnUntraced(function* openFirstPage(
  state: TaskState
) {
  return state.address === undefined
    ? undefined
    : yield* runStep(
        state,
        { _tag: "Open", url: state.address },
        { modelSaysItSends: false, preparesForm: false }
      );
});

const runMoves = Effect.fnUntraced(function* runMoves(
  state: TaskState,
  { task, limits, control, nextMove, engine }: BrowserTaskRequest
) {
  while (!state.progress.hasStopped()) {
    if ((yield* Clock.currentTimeMillis) >= limits.deadlineAtMillis) {
      return failedEnd("time_limit", state);
    }
    const reached = yield* control.reachedMoneyLimit;
    if (Option.isSome(reached)) {
      return failedEnd(reached.value, state);
    }
    const hint = state.progress.hint();
    if (hint !== undefined) {
      state.history.push(hint);
    }
    state.progress.startMove();
    state.mayKnowSiteText ||= state.steps.length > 0;
    const move = yield* nextMove({
      look: state.look,
      appeared: state.appeared,
      history: state.history,
      shown: state.shown.lines,
      canStopSending: engine.facts.canStopSending,
    }).pipe(Effect.result);
    if (move._tag === "Failure") {
      return failedEnd(move.failure, state);
    }
    const ended = yield* runMove(state, task, move.success);
    if (ended !== undefined) {
      return ended;
    }
  }
  return pageWaitsForData(state.stoppedSend) && state.look !== undefined
    ? ({
        outcome: "needs_owner",
        reason: "sending_stopped",
        page: pageOf(yield* lookNow(state, true)),
      } satisfies BrowserTaskEnd)
    : failedEnd("no_progress", state);
});

const formOnPageOf = (
  { pathOnAddress, stoppedSend }: TaskState,
  end: BrowserTaskEnd
): FormOnPage | undefined => {
  const form = end.outcome === "prepared" ? end.forms.at(-1) : undefined;
  return form && { _tag: "PreparedForm", form, pathOnAddress, stoppedSend };
};

const browseOn = (
  state: TaskState,
  request: BrowserTaskRequest,
  {
    getPage,
    start,
  }: {
    readonly getPage: Effect.Effect<
      OpenPage,
      BrowserFailed | BrowserTaskNotStarted,
      Scope.Scope
    >;
    readonly start: Effect.Effect<BrowserTaskEnd | undefined, BrowserFailed>;
  }
) =>
  Effect.gen(function* browseOnEffect() {
    const { control, engine } = request;
    const page = yield* getPage;
    yield* control.whileOpen({
      page,
      doing: () => state.doing,
    });
    const end =
      (yield* start) ??
      (yield* runMoves(state, {
        ...request,
        nextMove: (view) => moveOfRunningJob(request.nextMove(view), control),
      }));
    const shows = formOnPageOf(state, end);
    if (shows !== undefined && engine.maySendForms) {
      yield* control.holdPage(page, shows);
    }
    return end;
  }).pipe(Effect.scoped);

const browse = (state: TaskState, request: BrowserTaskRequest) => {
  const { task, control, limits, engine } = request;
  const { locale, timeZone } = task;
  return browseOn(state, request, {
    getPage: beforeDeadline(
      openPage(engine, {
        visitor: { locale, timeZone },
        recordMachineTime: control.recordMachineTime,
        endOfUse: control.closeUnlessHeld,
      }),
      limits.deadlineAtMillis
    ).pipe(
      Effect.tap(({ session }) =>
        Effect.sync(() => {
          state.session = lookOnlySessionOf(
            session,
            engine.facts.canStopSending
          );
        })
      )
    ),
    start: openFirstPage(state),
  });
};

const browseAfterDrop = (state: TaskState, request: BrowserTaskRequest) => {
  if (state.look !== undefined) {
    state.openRule.sawPage(state.look.url);
  }
  state.look = undefined;
  state.appeared = [];
  state.path = [];
  state.stoppedSend = undefined;
  state.progress.startOver();
  state.history.push(reconnectedNote);
  return browse(state, request);
};

const browseFrom = Effect.fnUntraced(function* browseFrom(
  held: Option.Option<HeldPage>,
  state: TaskState,
  request: BrowserTaskRequest
) {
  if (Option.isSome(held)) {
    const { page, shows } = held.value;
    if (
      shows._tag === "PreparedForm" &&
      (yield* takeOverPage(state, page, shows))
    ) {
      return yield* browseOn(state, request, {
        getPage: Effect.acquireRelease(
          Effect.succeed(page),
          request.control.closeUnlessHeld
        ),
        start: Effect.undefined,
      });
    }
    yield* page.close;
  }
  return yield* browse(state, request);
});

const withPreparedForms = (
  end: BrowserTaskEnd,
  { prepared }: TaskState
): BrowserTaskEnd => {
  const last = prepared.at(-1);
  return last === undefined || end.outcome === "prepared"
    ? end
    : { outcome: "prepared", page: { url: last.url }, forms: prepared };
};

const endOfFailure = (
  { reason, url }: BrowserFailed,
  state: TaskState
): BrowserTaskEnd =>
  reason === "excluded_site"
    ? blockedEnd(reason, { url: url ?? state.address ?? "" })
    : failedEnd(reason, state);

export const runBrowserTask = (
  request: BrowserTaskRequest
): Effect.Effect<BrowserTaskResult> =>
  Effect.gen(function* runBrowserTaskEffect() {
    const { task, limits, engine } = request;
    const { startUrl } = task;
    const state = newTaskState(request);
    if (
      startUrl !== undefined &&
      isOnExcludedSite(startUrl, engine.excludedSites)
    ) {
      return {
        ...withoutSiteTextWhenUnread(
          blockedEnd("excluded_site", { url: startUrl }),
          state
        ),
        steps: [],
      };
    }
    const end = yield* Effect.gen(function* browseInTurn() {
      const held = yield* taskTurn(request.control, limits.deadlineAtMillis);
      return yield* browseFrom(held, state, request).pipe(
        Effect.catchTag("BrowserFailed", (failure) =>
          failure.reason === "connection_dropped"
            ? browseAfterDrop(state, request)
            : Effect.fail(failure)
        )
      );
    }).pipe(
      Effect.scoped,
      Effect.catchTag("BrowserFailed", (failure) =>
        Effect.succeed(endOfFailure(failure, state))
      ),
      Effect.catchTag("BrowserTaskNotStarted", ({ reason }) =>
        Effect.succeed(failedEnd(reason, state))
      ),
      Effect.raceFirst(
        Effect.map(untilStopped(request.control), () =>
          failedEnd("stopped", state)
        )
      )
    );
    return {
      ...withPreparedForms(withoutSiteTextWhenUnread(end, state), state),
      steps: state.steps,
    };
  });
