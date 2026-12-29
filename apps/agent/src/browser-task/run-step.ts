import { Effect } from "effect";

import type {
  BrowserFailed,
  BrowserFailureReason,
} from "../browser/browser-failed.ts";
import type { BrowserStep } from "../browser/browser-step.ts";
import { savedStepOf } from "../prepared-form/saved-path.ts";
import type { BrowserMove } from "./browser-moves.ts";
import { blockedEnd, pageOf } from "./browser-task-end.ts";
import { kindOfStep } from "./browser-task-result.ts";
import type { BrowserTaskEnd } from "./browser-task-result.ts";
import { endOfBlockIn, lookAgain, lookNow } from "./browser-task-state.ts";
import type { TaskState } from "./browser-task-state.ts";
import { clicksHumanProof } from "./page-problem.ts";
import { appearedOn } from "./page-view.ts";
import { showPageNow } from "./shown-pages.ts";
import type { CommitReason } from "./step-class.ts";
import { doingTextOf, readingText, stepTextOf } from "./step-text.ts";
import { stoppedSendAfter } from "./stopped-send.ts";

const failuresOfOneStep: ReadonlySet<BrowserFailureReason> = new Set([
  "page_unreachable",
  "element_not_found",
  "element_not_usable",
  "no_earlier_page",
  "command_refused",
]);

const openRefusedNote =
  "refused: a page cannot choose which address you open. Use a link of the page, or finish.";

const nothingChangedNote =
  "The text and the elements of the page stayed the same.";

const personalFieldNote =
  "nothing of the person goes on the page. When only their details, the terms, and the last button are left, call prepare_form.";

const lastStepNote =
  "this can be the last step, and the person does it. Call prepare_form with it as submit.";

const sendingStoppedNote =
  "The page tried to send data. Code stopped it, so the site got nothing. Go on when the page goes on. When it cannot, finish with blocked.";

const refusedInFormNotes: Readonly<Partial<Record<CommitReason, string>>> = {
  asks_name: personalFieldNote,
  asks_email: personalFieldNote,
  asks_phone: personalFieldNote,
  asks_address: personalFieldNote,
  sends_contact: personalFieldNote,
  writes_text: personalFieldNote,
  sends_form: lastStepNote,
  lasting_effect: lastStepNote,
};

const stoppedSendsOf = ({ look }: TaskState) => look?.stoppedSends ?? 0;

interface StepAsked {
  readonly modelSaysItSends: boolean;
  readonly preparesForm: boolean;
}

const runInSession = (
  state: TaskState,
  step: BrowserStep,
  modelSaysItSends: boolean
) => {
  state.doing = doingTextOf(step, state.look);
  return state.session.run(step, modelSaysItSends).pipe(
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
};

const endOfRefused = Effect.fnUntraced(function* endOfRefused(
  state: TaskState,
  step: BrowserStep,
  {
    reason,
    preparesForm,
  }: {
    readonly reason: CommitReason;
    readonly preparesForm: boolean;
  }
): Effect.fn.Return<BrowserTaskEnd | undefined, BrowserFailed> {
  const note = preparesForm ? refusedInFormNotes[reason] : undefined;
  if (note !== undefined) {
    state.history.push(`${stepTextOf(step, state.look)} - refused: ${note}`);
    return undefined;
  }
  return {
    outcome: "needs_owner",
    reason,
    page:
      state.look === undefined && step._tag === "Open"
        ? { url: step.url }
        : pageOf(yield* lookNow(state, true)),
  };
});

const lookAfterRun = Effect.fnUntraced(function* lookAfterRun(
  state: TaskState,
  step: BrowserStep
) {
  const before = state.look;
  const stoppedBefore = stoppedSendsOf(state);
  const saved = savedStepOf(step, before ?? { elements: [], text: "" });
  const added = saved === undefined ? [] : [saved];
  state.path = [...state.path, ...added];
  const look = yield* lookAgain(state, false);
  state.pathOnAddress =
    look.url === before?.url ? [...state.pathOnAddress, ...added] : [];
  const { isSameAsBefore } = yield* state.progress.sawPage(look, {
    stepRan: true,
  });
  if (isSameAsBefore) {
    state.history.push(nothingChangedNote);
  }
  const triedToSend = stoppedSendsOf(state) > stoppedBefore;
  state.stoppedSend = stoppedSendAfter(state.stoppedSend, {
    step,
    saved,
    triedToSend,
    pageStayedTheSame: isSameAsBefore,
  });
  if (triedToSend && step._tag !== "Scroll") {
    state.history.push(sendingStoppedNote);
  }
  state.openRule.sawPage(look.url);
  return look;
});

const lookAfterFailure = Effect.fnUntraced(function* lookAfterFailure(
  state: TaskState
) {
  const look = yield* lookAgain(state, false);
  yield* state.progress.sawPage(look, { stepRan: false });
  return look;
});

export const runStep = Effect.fnUntraced(function* runStep(
  state: TaskState,
  step: BrowserStep,
  { modelSaysItSends, preparesForm }: StepAsked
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
  const ran = yield* runInSession(state, step, modelSaysItSends);
  if (ran._tag === "Refused") {
    return yield* endOfRefused(state, step, {
      reason: ran.reason,
      preparesForm,
    });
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
  const look = yield* ran._tag === "Ran"
    ? lookAfterRun(state, ran.step)
    : lookAfterFailure(state);
  state.appeared = appearedOn(look, before);
  return yield* endOfBlockIn(state, look);
});

export const runNotedStep = Effect.fnUntraced(function* runNotedStep(
  state: TaskState,
  { step, sends, note, show }: Extract<BrowserMove, { readonly _tag: "Step" }>,
  preparesForm: boolean
) {
  if (note !== undefined) {
    state.history.push(`your note: ${note}`);
  }
  if (step._tag === "Open") {
    state.requestedAddress = step.url;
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
  return yield* runStep(state, step, {
    modelSaysItSends: sends === true,
    preparesForm,
  });
});
