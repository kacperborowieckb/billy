import { Clock, Effect, Option } from "effect";

import type { BrowserEngine } from "../browser/browser-engine.ts";
import type {
  BrowserFailed,
  BrowserFailureReason,
} from "../browser/browser-failed.ts";
import type { BrowserLook } from "../browser/browser-look.ts";
import type { BrowserStep } from "../browser/browser-step.ts";
import type { BrowserMove, NextMove } from "./browser-moves.ts";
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
  SeenPage,
} from "./browser-task-result.ts";
import { lookOnlySessionOf } from "./look-only-session.ts";
import type { LookOnlySession } from "./look-only-session.ts";
import { openRuleOf } from "./open-rule.ts";
import type { OpenRule } from "./open-rule.ts";
import { quotesNotUsableIn } from "./page-quotes.ts";

export interface BrowserTaskLimits {
  readonly maxSteps: number;
  readonly deadlineAtMillis: number;
}

export interface BrowserTaskRequest {
  readonly task: BrowserTaskGoal;
  readonly knownUrls: readonly string[];
  readonly limits: BrowserTaskLimits;
  readonly engine: BrowserEngine["Service"];
  readonly nextMove: NextMove<BrowserTaskView, BrowserTaskFailureReason>;
}

interface TaskState {
  readonly session: LookOnlySession;
  readonly openRule: OpenRule;
  readonly history: string[];
  readonly steps: BrowserStepKind[];
  look: BrowserLook | undefined;
}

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
  look: BrowserLook | undefined
): BrowserTaskEnd => ({
  outcome: "failed",
  reason,
  ...(look === undefined ? {} : { page: pageOf(look) }),
});

const lookAgain = Effect.fnUntraced(function* lookAgain(
  state: TaskState,
  screenshot: boolean
) {
  const look = yield* state.session.look({ screenshot });
  state.look =
    look.text === "" && look.screenshot === undefined
      ? yield* state.session.look({ screenshot: true })
      : look;
  return state.look;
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
          : pageOf(yield* lookAgain(state, true)),
    };
  }
  state.steps.push(kindOfStep(step));
  state.history.push(
    ran._tag === "Ran" ? `${text} - done` : `${text} - failed: ${ran.reason}`
  );
  const { url } = yield* lookAgain(state, false);
  if (ran._tag === "Ran") {
    state.openRule.sawPage(url);
  }
  return undefined;
});

const finish = Effect.fnUntraced(function* finish(
  state: TaskState,
  { result, quotes }: Extract<BrowserMove, { readonly _tag: "Finish" }>
): Effect.fn.Return<BrowserTaskEnd | undefined, BrowserFailed> {
  if (state.look === undefined) {
    state.history.push("finish - refused: no page is open yet.");
    return undefined;
  }
  const look = yield* lookAgain(state, true);
  if (result !== "found") {
    return { outcome: result, page: pageOf(look) };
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
  { task, limits, nextMove }: BrowserTaskRequest
) {
  if (task.startUrl !== undefined) {
    const ended = yield* runStep(state, { _tag: "Open", url: task.startUrl });
    if (ended !== undefined) {
      return ended;
    }
  }
  for (let count = 0; count < limits.maxSteps; count += 1) {
    if ((yield* Clock.currentTimeMillis) >= limits.deadlineAtMillis) {
      return failedEnd("time_limit", state.look);
    }
    const move = yield* nextMove({
      look: state.look,
      history: state.history,
    }).pipe(Effect.result);
    if (move._tag === "Failure") {
      return failedEnd(move.failure, state.look);
    }
    const ended = yield* runMove(state, move.success);
    if (ended !== undefined) {
      return ended;
    }
  }
  return failedEnd("step_limit", state.look);
});

export const runBrowserTask = (
  request: BrowserTaskRequest
): Effect.Effect<BrowserTaskResult> =>
  Effect.gen(function* runBrowserTaskEffect() {
    const steps: BrowserStepKind[] = [];
    const end = yield* Effect.gen(function* openSession() {
      const { locale, timeZone } = request.task;
      const session = yield* request.engine.open({ locale, timeZone });
      return yield* runMoves(
        {
          session: lookOnlySessionOf(session),
          openRule: openRuleOf(request.knownUrls),
          history: [],
          steps,
          look: undefined,
        },
        request
      );
    }).pipe(
      Effect.scoped,
      Effect.catchTag("BrowserFailed", ({ reason }) =>
        Effect.succeed(failedEnd(reason, undefined))
      )
    );
    return { ...end, steps };
  });
