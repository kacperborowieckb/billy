import { Effect, Option } from "effect";

import type { OpenPage } from "../browser/open-page.ts";
import { numberOfSaved } from "../prepared-form/saved-path.ts";
import { lookNow } from "./browser-task-state.ts";
import type { TaskState } from "./browser-task-state.ts";
import type { FormOnPage } from "./held-page.ts";
import { lookOnlySessionOf } from "./look-only-session.ts";
import { blockReasonOf } from "./look-past-block.ts";

const longestTakeOver = "10 seconds";

const openPageNote =
  "The page of the form that was ready is still open, with its choices. Go on from it: go back, or use a link of the page. When it has no way back, open the start page.";

export const takeOverPage = Effect.fnUntraced(function* takeOverPage(
  state: TaskState,
  { session }: OpenPage,
  { form, pathOnAddress, stoppedSend }: FormOnPage
) {
  const before = { address: state.address, session: state.session };
  state.session = lookOnlySessionOf(session, true);
  const look = yield* lookNow(state, false).pipe(
    Effect.timeout(longestTakeOver),
    Effect.option,
    Effect.map(Option.getOrUndefined)
  );
  if (
    look === undefined ||
    blockReasonOf(look) !== undefined ||
    numberOfSaved(form.submit, look.elements) === undefined
  ) {
    Object.assign(state, { ...before, look: undefined });
    return false;
  }
  state.path = form.path;
  state.pathOnAddress = pathOnAddress;
  state.stoppedSend = stoppedSend;
  state.openRule.sawPage(look.url);
  yield* state.progress.sawPage(look, { stepRan: false });
  state.history.push(openPageNote);
  return true;
});
