import { Clock, Effect, Option } from "effect";

import type { BrowserEngine } from "../browser/browser-engine.ts";
import { BrowserFailed } from "../browser/browser-failed.ts";
import type { BrowserFailureReason } from "../browser/browser-failed.ts";
import type { BrowserLook } from "../browser/browser-look.ts";
import type { BrowserStep } from "../browser/browser-step.ts";
import { isOnExcludedSite } from "../browser/excluded-sites.ts";
import { isWebAddress } from "../page-read/page-url.ts";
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
  BrowserStepKind,
  BrowserTaskEnd,
  BrowserTaskFailureReason,
  BrowserTaskResult,
} from "./browser-task-result.ts";
import { quotesWithoutMarks, refusalOfFound } from "./found-answer.ts";
import { lookOnlySessionOf } from "./look-only-session.ts";
import type { LookOnlySession } from "./look-only-session.ts";
import { blockReasonOf, lookPastBlock } from "./look-past-block.ts";
import { openRuleOf } from "./open-rule.ts";
import type { OpenRule } from "./open-rule.ts";
import { clicksHumanProof, pageProblemOf } from "./page-problem.ts";
import { appearedOn } from "./page-view.ts";
import { shownPagesOf } from "./shown-pages.ts";
import type { ShownPages, ShowPage } from "./shown-pages.ts";
import { doingTextOf, readingText, stepTextOf } from "./step-text.ts";

export interface BrowserTaskLimits {
  readonly maxSteps: number;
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

interface TaskState {
  readonly openRule: OpenRule;
  readonly latePageWaitMillis: number;
  readonly history: string[];
  readonly steps: BrowserStepKind[];
  readonly shown: ShownPages;
  doing: string;
  session: LookOnlySession;
  moveCount: number;
  look: BrowserLook | undefined;
  appeared: BrowserTaskView["appeared"];
  address: string | undefined;
  isUnreachable: boolean;
}

const noBrowser = Effect.fail(
  new BrowserFailed({
    reason: "engine_unavailable",
    detail: "no browser is open",
  })
);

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

const lookNow = Effect.fnUntraced(function* lookNow(
  state: TaskState,
  screenshot: boolean
) {
  const look = yield* state.session.look({ screenshot });
  const seen =
    look.text === "" && look.screenshot === undefined
      ? yield* state.session.look({ screenshot: true })
      : look;
  state.look = seen;
  if (isWebAddress(seen.url)) {
    state.address = seen.url;
  }
  return seen;
});

const lookAgain = (state: TaskState, screenshot: boolean) =>
  lookPastBlock(lookNow(state, screenshot), state.latePageWaitMillis);

const endOfBlockIn = Effect.fnUntraced(function* endOfBlockIn(
  state: TaskState,
  seen: BrowserLook
) {
  if (blockReasonOf(seen) === undefined) {
    return;
  }
  const look = yield* lookNow(state, true);
  const reason = blockReasonOf(look);
  return reason === undefined ? undefined : blockedEnd(reason, pageOf(look));
});

const runStep = Effect.fnUntraced(function* runStep(
  state: TaskState,
  step: BrowserStep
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
  const ran = yield* state.session.run(step).pipe(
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
  state.appeared = appearedOn(look, before);
  if (ran._tag === "Ran") {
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

const alreadyShownNote =
  "show - not needed: the person already has a picture of this page as it is now.";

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
  const page = {
    ...pageOf(look),
    ...(show !== undefined && isNewPicture ? { comment: show } : {}),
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
    hasPicture:
      (show !== undefined && state.shown.isOn) || state.shown.lines.length > 0,
  });
  if (refusal === undefined) {
    return { outcome: "found", page, ...found };
  }
  state.history.push(`finish - refused: ${refusal}`);
  return undefined;
});

const showPageNow = Effect.fnUntraced(function* showPageNow(
  { shown, look, session, history }: TaskState,
  comment: string
) {
  if (look === undefined || !shown.isOn) {
    return;
  }
  const picture = yield* session.picture;
  if (!shown.takes(look, picture)) {
    history.push(alreadyShownNote);
    return;
  }
  yield* shown.show(look, { ...picture, comment });
});

const runNotedStep = Effect.fnUntraced(function* runNotedStep(
  state: TaskState,
  { step, note, show }: Extract<BrowserMove, { readonly _tag: "Step" }>
) {
  if (note !== undefined) {
    state.history.push(`your note: ${note}`);
  }
  if (show !== undefined) {
    yield* showPageNow(state, show).pipe(
      Effect.catchTag("BrowserFailed", (failure) => {
        if (!failuresOfOneStep.has(failure.reason)) {
          return Effect.fail(failure);
        }
        state.history.push(`show - failed: ${failure.message}`);
        return Effect.void;
      })
    );
  }
  return yield* runStep(state, step);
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
  { task, limits, nextMove }: BrowserTaskRequest
) {
  if (state.address !== undefined) {
    const ended = yield* runStep(state, { _tag: "Open", url: state.address });
    if (ended !== undefined) {
      return ended;
    }
  }
  for (; state.moveCount < limits.maxSteps; state.moveCount += 1) {
    if ((yield* Clock.currentTimeMillis) >= limits.deadlineAtMillis) {
      return failedEnd("time_limit", state);
    }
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
  return failedEnd("step_limit", state);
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
    const { task, knownUrls, limits, engine } = request;
    const { startUrl } = task;
    if (
      startUrl !== undefined &&
      isOnExcludedSite(startUrl, engine.excludedSites)
    ) {
      return { ...blockedEnd("excluded_site", { url: startUrl }), steps: [] };
    }
    const state: TaskState = {
      openRule: openRuleOf(knownUrls),
      latePageWaitMillis: limits.latePageWaitMillis,
      history: [],
      steps: [],
      shown: shownPagesOf(
        task.pictures === "none" ? undefined : request.showPage
      ),
      doing: readingText,
      session: {
        look: () => noBrowser,
        picture: noBrowser,
        run: () => noBrowser,
      },
      moveCount: 0,
      look: undefined,
      appeared: [],
      address: startUrl,
      isUnreachable: false,
    };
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
