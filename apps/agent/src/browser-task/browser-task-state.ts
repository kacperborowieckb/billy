import { Effect } from "effect";

import { BrowserFailed } from "../browser/browser-failed.ts";
import type { BrowserLook } from "../browser/browser-look.ts";
import { isWebAddress } from "../page-read/page-url.ts";
import type { PreparedForm } from "../prepared-form/prepared-form.ts";
import type { SavedStep } from "../prepared-form/saved-path.ts";
import { blockedEnd, pageOf } from "./browser-task-end.ts";
import type { BrowserTaskView } from "./browser-task-prompt.ts";
import type { BrowserStepKind } from "./browser-task-result.ts";
import type { LookOnlySession } from "./look-only-session.ts";
import { blockReasonOf, lookPastBlock } from "./look-past-block.ts";
import { openRuleOf } from "./open-rule.ts";
import type { OpenRule } from "./open-rule.ts";
import type { BrowserTaskRequest } from "./run-browser-task.ts";
import { shownPagesOf } from "./shown-pages.ts";
import type { ShownPages } from "./shown-pages.ts";
import { readingText } from "./step-text.ts";
import type { StoppedSend } from "./stopped-send.ts";
import { taskProgressOf } from "./task-progress.ts";
import type { TaskProgress } from "./task-progress.ts";

export interface TaskState {
  readonly openRule: OpenRule;
  readonly latePageWaitMillis: number;
  readonly history: string[];
  readonly steps: BrowserStepKind[];
  readonly shown: ShownPages;
  readonly progress: TaskProgress;
  doing: string;
  session: LookOnlySession;
  look: BrowserLook | undefined;
  appeared: BrowserTaskView["appeared"];
  address: string | undefined;
  requestedAddress: string | undefined;
  mayKnowSiteText: boolean;
  isUnreachable: boolean;
  stoppedSend: StoppedSend | undefined;
  path: readonly SavedStep[];
  pathOnAddress: readonly SavedStep[];
  prepared: readonly PreparedForm[];
}

const noBrowser = Effect.fail(
  new BrowserFailed({
    reason: "engine_unavailable",
    detail: "no browser is open",
  })
);

export const newTaskState = ({
  task,
  knownUrls,
  limits,
  showPage,
  startsWithSiteText,
}: Pick<
  BrowserTaskRequest,
  "task" | "knownUrls" | "limits" | "showPage" | "startsWithSiteText"
>): TaskState => ({
  openRule: openRuleOf(knownUrls),
  latePageWaitMillis: limits.latePageWaitMillis,
  history: [],
  steps: [],
  shown: shownPagesOf(task.pictures === "none" ? undefined : showPage),
  progress: taskProgressOf(limits.maxMovesWithNothingNew),
  doing: readingText,
  session: {
    look: () => noBrowser,
    picture: noBrowser,
    run: () => noBrowser,
  },
  look: undefined,
  appeared: [],
  address: task.startUrl,
  requestedAddress: task.startUrl,
  mayKnowSiteText: startsWithSiteText,
  isUnreachable: false,
  stoppedSend: undefined,
  path: [],
  pathOnAddress: [],
  prepared: [],
});

export const lookNow = Effect.fnUntraced(function* lookNow(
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

export const lookAgain = (state: TaskState, screenshot: boolean) =>
  lookPastBlock(lookNow(state, screenshot), state.latePageWaitMillis);

export const endOfBlockIn = Effect.fnUntraced(function* endOfBlockIn(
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
