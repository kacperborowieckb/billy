import { Clock, Effect, Option } from "effect";

import type { BrowserEngine } from "../browser/browser-engine.ts";
import type {
  BrowserFailed,
  BrowserFailureReason,
} from "../browser/browser-failed.ts";
import type { BrowserLook } from "../browser/browser-look.ts";
import type { BrowserStep } from "../browser/browser-step.ts";
import { isOnExcludedSite } from "../browser/excluded-sites.ts";
import type { BrowserMove, NextMove } from "./browser-moves.ts";
import {
  beforeDeadline,
  moveOfRunningJob,
  taskTurn,
  untilStopped,
} from "./browser-task-control.ts";
import type { BrowserTaskControl } from "./browser-task-control.ts";
import { blockedEnd, failedEnd, pageOf } from "./browser-task-end.ts";
import type {
  BrowserTaskGoal,
  BrowserTaskView,
} from "./browser-task-prompt.ts";
import { kindOfStep } from "./browser-task-result.ts";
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
import { quotesWithoutMarks, refusalOfFound } from "./found-answer.ts";
import { lookOnlySessionOf } from "./look-only-session.ts";
import { clicksHumanProof, pageProblemOf } from "./page-problem.ts";
import { appearedOn } from "./page-view.ts";
import { notKeptNote, showPageNow } from "./shown-pages.ts";
import type { ShowPage } from "./shown-pages.ts";
import { doingTextOf, readingText, stepTextOf } from "./step-text.ts";

export interface BrowserTaskLimits {
  readonly maxMovesWithNothingNew: number;
  readonly deadlineAtMillis: number;
  readonly latePageWaitMillis: number;
}

export interface BrowserTaskRequest {
  readonly task: BrowserTaskGoal;
  readonly knownUrls: readonly string[];
  readonly limits: BrowserTaskLimits;
  readonly engine: BrowserEngine["Service"];
  readonly control: BrowserTaskControl;
  readonly showPage: ShowPage;
  readonly nextMove: NextMove<BrowserTaskView, BrowserTaskFailureReason>;
}

type FinishMove = Extract<BrowserMove, { readonly _tag: "Finish" }>;

const failuresOfOneStep: ReadonlySet<BrowserFailureReason> = new Set([
  "page_unreachable",
  "element_not_found",
  "element_not_usable",
  "no_earlier_page",
  "command_refused",
]);

const noMoveNote =
  "Your last answer was not a valid tool call, so nothing happened.";

const openRefusedNote =
  "refused: a page cannot choose which address you open. Use a link of the page, or finish.";

const reconnectedNote =
  "The connection to the browser dropped. A new browser opened the last page again. Typed text, chosen options, and cookies are gone.";

const nothingChangedNote =
  "The text and the elements of the page stayed the same.";

const runStep = Effect.fnUntraced(function* runStep(
  state: TaskState,
  step: BrowserStep,
  modelSaysItSends = false
): Effect.fn.Return<BrowserTaskEnd | undefined, BrowserFailed> {
  const text = stepTextOf(step, state.look);
  if (step._tag === "Open" && !state.openRule.permits(step.url)) {
    state.history.push(`${text} - ${openRefusedNote}`);
    return undefined;
  }
  if (clicksHumanProof(step, state.look)) {
    return blockedEnd("challenge", pageOf(yield* lookNow(state, true)));
  }
  if (step._tag === "Open") {
    state.address = step.url;
  }
  state.doing = doingTextOf(step, state.look);
  const ran = yield* state.session.run(step, modelSaysItSends).pipe(
    Effect.ensuring(
      Effect.sync(() => {
        state.doing = readingText;
      })
    ),
    Effect.catchTag("BrowserFailed", (failure) =>
      failuresOfOneStep.has(failure.reason)
        ? Effect.succeed({ _tag: "NotDone", failure } as const)
        : Effect.fail(failure)
    )
  );
  if (ran._tag === "Refused") {
    return {
      outcome: "needs_owner",
      reason: ran.reason,
      page:
        state.look === undefined && step._tag === "Open"
          ? { url: step.url }
          : pageOf(yield* lookNow(state, true)),
    };
  }
  state.isUnreachable =
    ran._tag === "NotDone" && ran.failure.reason === "page_unreachable";
  state.steps.push(kindOfStep(step));
  state.history.push(
    ran._tag === "Ran"
      ? `${text} - done`
      : `${text} - failed: ${ran.failure.message}`
  );
  const before = state.look;
  const look = yield* lookAgain(state, false);
  const stepRan = ran._tag === "Ran";
  const { isSameAsBefore } = yield* state.progress.sawPage(look, { stepRan });
  if (stepRan && isSameAsBefore) {
    state.history.push(nothingChangedNote);
  }
  state.appeared = appearedOn(look, before);
  if (stepRan) {
    state.openRule.sawPage(look.url);
  }
  return yield* endOfBlockIn(state, look);
});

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
  { result, quotes, answer, show }: FinishMove
): Effect.fn.Return<BrowserTaskEnd | undefined, BrowserFailed> {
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
    return result === "blocked"
      ? blockedEnd("block_page", page)
      : { outcome: result, page };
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

const runNotedStep = Effect.fnUntraced(function* runNotedStep(
  state: TaskState,
  { step, sends, note, show }: Extract<BrowserMove, { readonly _tag: "Step" }>
) {
  if (note !== undefined) {
    state.history.push(`your note: ${note}`);
  }
  if (show !== undefined) {
    const picturesBefore = state.shown.lines.length;
    yield* showPageNow(state, show).pipe(
      Effect.catchTag("BrowserFailed", (failure) => {
        if (!failuresOfOneStep.has(failure.reason)) {
          return Effect.fail(failure);
        }
        state.history.push(`show - failed: ${failure.message}`);
        return Effect.void;
      })
    );
    if (state.shown.lines.length > picturesBefore) {
      state.progress.broughtNews();
    }
  }
  return yield* runStep(state, step, sends);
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
    onSome: (found) =>
      found._tag === "Finish"
        ? finish(state, task, found)
        : runNotedStep(state, found),
  });

const runMoves = Effect.fnUntraced(function* runMoves(
  state: TaskState,
  { task, limits, control, nextMove }: BrowserTaskRequest
) {
  if (state.address !== undefined) {
    const ended = yield* runStep(state, { _tag: "Open", url: state.address });
    if (ended !== undefined) {
      return ended;
    }
  }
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
    const move = yield* nextMove({
      look: state.look,
      appeared: state.appeared,
      history: state.history,
      shown: state.shown.lines,
    }).pipe(Effect.result);
    if (move._tag === "Failure") {
      return failedEnd(move.failure, state);
    }
    const ended = yield* runMove(state, task, move.success);
    if (ended !== undefined) {
      return ended;
    }
  }
  return failedEnd("no_progress", state);
});

const browse = (state: TaskState, request: BrowserTaskRequest) =>
  Effect.gen(function* browseEffect() {
    const { locale, timeZone } = request.task;
    const session = yield* beforeDeadline(
      request.engine.open(
        { locale, timeZone },
        request.control.recordMachineTime
      ),
      request.limits.deadlineAtMillis
    );
    state.session = lookOnlySessionOf(session);
    yield* request.control.whileOpen({
      picture: session.picture,
      doing: () => state.doing,
    });
    return yield* runMoves(state, {
      ...request,
      nextMove: (view) =>
        moveOfRunningJob(request.nextMove(view), request.control),
    });
  }).pipe(Effect.scoped);

const browseAfterDrop = (state: TaskState, request: BrowserTaskRequest) => {
  if (state.look !== undefined) {
    state.openRule.sawPage(state.look.url);
  }
  state.look = undefined;
  state.appeared = [];
  state.progress.startOver();
  state.history.push(reconnectedNote);
  return browse(state, request);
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
    if (
      startUrl !== undefined &&
      isOnExcludedSite(startUrl, engine.excludedSites)
    ) {
      return { ...blockedEnd("excluded_site", { url: startUrl }), steps: [] };
    }
    const state = newTaskState(request);
    const end = yield* Effect.gen(function* browseInTurn() {
      yield* taskTurn(request.control, limits.deadlineAtMillis);
      return yield* browse(state, request).pipe(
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
    return { ...end, steps: state.steps };
  });
