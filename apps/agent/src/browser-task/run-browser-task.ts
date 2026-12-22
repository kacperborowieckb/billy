import { Clock, Effect, Option } from "effect";

import type { BrowserEngine } from "../browser/browser-engine.ts";
import { BrowserFailed } from "../browser/browser-failed.ts";
import type { BrowserFailureReason } from "../browser/browser-failed.ts";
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
import type {
  BrowserTaskGoal,
  BrowserTaskView,
} from "./browser-task-prompt.ts";
import { kindOfStep } from "./browser-task-result.ts";
import type {
  BrowserStepKind,
  BrowserTaskBlockReason,
  BrowserTaskEnd,
  BrowserTaskFailureReason,
  BrowserTaskResult,
  SeenPage,
} from "./browser-task-result.ts";
import { lookOnlySessionOf } from "./look-only-session.ts";
import type { LookOnlySession } from "./look-only-session.ts";
import { blockReasonOf, lookPastBlock } from "./look-past-block.ts";
import { openRuleOf } from "./open-rule.ts";
import type { OpenRule } from "./open-rule.ts";
import { asksForHumanProof, pageProblemOf } from "./page-problem.ts";
import { quotesNotUsableIn } from "./page-quotes.ts";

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
  readonly nextMove: NextMove<BrowserTaskView, BrowserTaskFailureReason>;
}

interface TaskState {
  readonly openRule: OpenRule;
  readonly latePageWaitMillis: number;
  readonly history: string[];
  readonly steps: BrowserStepKind[];
  session: LookOnlySession;
  moveCount: number;
  look: BrowserLook | undefined;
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

const isWebAddress = (url: string) => /^https?:/iu.test(url);

const reconnectedNote =
  "The connection to the browser dropped. A new browser opened the last page again. Typed text, chosen options, and cookies are gone.";

const stepTextOf = (step: BrowserStep, look: BrowserLook | undefined) => {
  const nameOf = (number: number) =>
    JSON.stringify(
      look?.elements.find((element) => element.number === number)?.name ?? ""
    );
  switch (step._tag) {
    case "Open": {
      return `open ${step.url}`;
    }
    case "Click": {
      return `click ${nameOf(step.element)}`;
    }
    case "Type": {
      return `type ${JSON.stringify(step.text)} in ${nameOf(step.element)}`;
    }
    case "Choose": {
      return `choose ${JSON.stringify(step.option)} in ${nameOf(step.element)}`;
    }
    case "Scroll": {
      return `scroll ${step.direction}`;
    }
    case "Back": {
      return "go back";
    }
    default: {
      return step satisfies never;
    }
  }
};

const pageOf = ({
  url,
  screenshot,
}: Pick<BrowserLook, "url" | "screenshot">): SeenPage => ({
  url,
  ...(screenshot === undefined ? {} : { screenshot }),
});

const failedEnd = (
  reason: BrowserTaskFailureReason,
  { address }: Pick<TaskState, "address">
): BrowserTaskEnd => ({
  outcome: "failed",
  reason,
  ...(address === undefined ? {} : { page: { url: address } }),
});

const blockedEnd = (
  reason: BrowserTaskBlockReason,
  page: SeenPage
): BrowserTaskEnd => ({ outcome: "blocked", reason, page });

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

const clicksHumanProof = (step: BrowserStep, look: BrowserLook | undefined) =>
  step._tag === "Click" &&
  look?.elements.some(
    ({ number, name }) => number === step.element && asksForHumanProof(name)
  ) === true;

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
  const ran = yield* state.session
    .run(step)
    .pipe(
      Effect.catchTag("BrowserFailed", (failure) =>
        failuresOfOneStep.has(failure.reason)
          ? Effect.succeed({ _tag: "NotDone", reason: failure.reason } as const)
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
    ran._tag === "NotDone" && ran.reason === "page_unreachable";
  state.steps.push(kindOfStep(step));
  state.history.push(
    ran._tag === "Ran" ? `${text} - done` : `${text} - failed: ${ran.reason}`
  );
  const look = yield* lookAgain(state, false);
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

const finish = Effect.fnUntraced(function* finish(
  state: TaskState,
  { result, quotes }: Extract<BrowserMove, { readonly _tag: "Finish" }>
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
  if (result !== "found") {
    const problem = problemOfUnfinished(state, look);
    if (problem !== undefined) {
      return failedEnd(problem, state);
    }
    return result === "blocked"
      ? blockedEnd("block_page", pageOf(look))
      : { outcome: result, page: pageOf(look) };
  }
  const notUsable = quotesNotUsableIn(look, quotes);
  if (quotes.length > 0 && notUsable.length === 0) {
    return { outcome: "found", page: pageOf(look), quotes };
  }
  state.history.push(
    quotes.length === 0
      ? "finish - refused: found needs exact quotes from the page."
      : `finish - refused: these quotes are not in the page as it is now, or they are crossed out or disabled: ${JSON.stringify(notUsable)}`
  );
  return undefined;
});

const runMove = (state: TaskState, move: Option.Option<BrowserMove>) =>
  Option.match(move, {
    onNone: () =>
      Effect.sync((): BrowserTaskEnd | undefined => {
        state.history.push(noMoveNote);
        return undefined;
      }),
    onSome: (found) =>
      found._tag === "Finish"
        ? finish(state, found)
        : runStep(state, found.step),
  });

const runMoves = Effect.fnUntraced(function* runMoves(
  state: TaskState,
  { limits, nextMove }: BrowserTaskRequest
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
      history: state.history,
    }).pipe(Effect.result);
    if (move._tag === "Failure") {
      return failedEnd(move.failure, state);
    }
    const ended = yield* runMove(state, move.success);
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
    return yield* runMoves(state, {
      ...request,
      nextMove: (view) =>
        moveOfRunningJob(request.nextMove(view), request.control),
    });
  }).pipe(Effect.scoped);

const browseAfterDrop = (state: TaskState, request: BrowserTaskRequest) => {
  state.look = undefined;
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
      session: { look: () => noBrowser, run: () => noBrowser },
      moveCount: 0,
      look: undefined,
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
