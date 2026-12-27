import { Effect } from "effect";

import type { BrowserFailed } from "../browser/browser-failed.ts";
import type { BrowserElement, BrowserLook } from "../browser/browser-look.ts";
import { isSameElement } from "../browser/same-element.ts";
import { factsNotShown, prepareForm } from "../prepared-form/prepare-form.ts";
import type { FormSituation } from "../prepared-form/prepare-form.ts";
import type {
  FormFact,
  FormStopReason,
} from "../prepared-form/prepared-form.ts";
import { localDayNow } from "../time/local-day.ts";
import type { HandOverMove, PrepareFormMove } from "./browser-moves.ts";
import { pageOf } from "./browser-task-end.ts";
import { isBlockReason } from "./browser-task-result.ts";
import type { BrowserTaskEnd } from "./browser-task-result.ts";
import { endOfBlockIn, lookAgain } from "./browser-task-state.ts";
import type { TaskState } from "./browser-task-state.ts";
import { quotesNotUsableIn } from "./page-quotes.ts";
import { buttonThatNeedsData } from "./stopped-send.ts";

const mostOptions = 3;

const lookAtForm = Effect.fnUntraced(function* lookAtForm(state: TaskState) {
  const look = yield* lookAgain(state, true);
  return { look, blocked: yield* endOfBlockIn(state, look) };
});

const isStillThere = (
  numbers: readonly (number | undefined)[],
  before: readonly BrowserElement[],
  now: readonly BrowserElement[]
) =>
  numbers.every((number) => {
    const seen = before.find((element) => element.number === number);
    const found = now.find((element) => element.number === number);
    return (
      seen === undefined || (found !== undefined && isSameElement(seen, found))
    );
  });

const noteOf = (state: TaskState, move: string, why: string) => {
  state.history.push(`${move} - refused: ${why}`);
};

const stoppedFormEnd = (
  look: BrowserLook,
  reason: FormStopReason,
  ready: readonly FormFact[]
): BrowserTaskEnd =>
  isBlockReason(reason)
    ? { outcome: "blocked", reason, page: pageOf(look), ready }
    : { outcome: "needs_owner", reason, page: pageOf(look), ready };

export const prepare = Effect.fnUntraced(function* prepare(
  state: TaskState,
  {
    errand,
    locale,
    timeZone,
  }: Pick<FormSituation, "errand" | "locale"> & { readonly timeZone: string },
  move: PrepareFormMove
): Effect.fn.Return<BrowserTaskEnd | undefined, BrowserFailed> {
  if (state.look === undefined) {
    noteOf(state, "prepare_form", "no page is open yet.");
    return undefined;
  }
  const { elements: seen } = state.look;
  const { look, blocked } = yield* lookAtForm(state);
  if (blocked !== undefined) {
    return blocked;
  }
  if (!isStillThere([move.submit, move.textField], seen, look.elements)) {
    noteOf(state, "prepare_form", "the page changed. Read it again.");
    return undefined;
  }
  const result = prepareForm(move, {
    look,
    errand,
    locale,
    today: yield* localDayNow(timeZone),
    path: state.path,
    pathOnAddress: state.pathOnAddress,
    buttonThatNeedsData: buttonThatNeedsData(state.stoppedSend),
  });
  switch (result._tag) {
    case "Refused": {
      noteOf(state, "prepare_form", result.why);
      return undefined;
    }
    case "Stopped": {
      return stoppedFormEnd(
        look,
        result.reason,
        move.facts.filter((fact) => factsNotShown(look, [fact]).length === 0)
      );
    }
    case "Prepared": {
      state.prepared = [...state.prepared, result.form];
      if (move.anotherOption !== true || state.prepared.length >= mostOptions) {
        return {
          outcome: "prepared",
          page: pageOf(look),
          forms: state.prepared,
        };
      }
      state.progress.broughtNews();
      state.history.push(
        `prepare_form - done: option ${state.prepared.length} is kept, ${JSON.stringify(result.form.facts.map(({ quote }) => quote))}. Now prepare the next option, or finish when there is none.`
      );
      return undefined;
    }
    default: {
      return result satisfies never;
    }
  }
});

export const handOver = Effect.fnUntraced(function* handOver(
  state: TaskState,
  { reason, quote, facts }: HandOverMove
): Effect.fn.Return<BrowserTaskEnd | undefined, BrowserFailed> {
  if (state.look === undefined) {
    noteOf(state, "hand_over", "no page is open yet.");
    return undefined;
  }
  const { look, blocked } = yield* lookAtForm(state);
  if (blocked !== undefined) {
    return blocked;
  }
  if (quotesNotUsableIn(look, [quote]).length > 0) {
    noteOf(state, "hand_over", "the quote is not in the page as it is now.");
    return undefined;
  }
  return stoppedFormEnd(
    look,
    reason,
    facts.filter((fact) => factsNotShown(look, [fact]).length === 0)
  );
});
