import { DateTime, Effect, Option, Schema } from "effect";

import type { BrowseRequest } from "../approval/browse-request.ts";
import { isFoundAmong, urlsInText } from "../approval/found-urls.ts";
import { resultSources } from "../approval/result-sources.ts";
import type { BackgroundJobs } from "../background-job/background-jobs.ts";
import type { NewestWords } from "../background-job/job-steering.ts";
import type { TakenPicture } from "../background-job/taken-pictures.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { machineCostUsdOf } from "../browser/browser-engine.ts";
import type { BrowserEngine } from "../browser/browser-engine.ts";
import type { PagePicture } from "../browser/browser-look.ts";
import { contactDetailMaskOf } from "../contact-details/contact-detail-mask.ts";
import { contactDetailNames } from "../contact-details/contact-detail-names.ts";
import type { ContactDetails } from "../contact-details/contact-details.ts";
import type { Journal } from "../journal/journal.ts";
import type { ToolFailed } from "../model-gateway/agent-tool.ts";
import { attemptTimeoutMillis } from "../model-gateway/model-call-policy.ts";
import type { ModelGateway } from "../model-gateway/model-gateway.ts";
import type { RecordToolCost } from "../model-gateway/usage-ledger.ts";
import { unmarkUntrustedContent } from "../notes/note.ts";
import type { TrustLevel } from "../notes/note.ts";
import { pageDestinationOf } from "../page-read/page-read-names.ts";
import { pageAddressOf, pageHostOf } from "../page-read/page-url.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { RecordedToolServices } from "../personal-agent/recorded-tool.ts";
import type { FormErrand } from "../prepared-form/prepare-form.ts";
import { textFoundInWords } from "../routine/owner-words.ts";
import { currentTimeText } from "../time/local-time.ts";
import { refusedWhenPrivate } from "../web-search/private-query-refusal.ts";
import type { PrivateQueryRefusalOf } from "../web-search/private-query-refusal.ts";
import type { MoneyLimit } from "./browser-task-control.ts";
import { BrowserTaskInput, FormTaskInput } from "./browser-task-input.ts";
import type { TaskInput } from "./browser-task-input.ts";
import { nextMoveFromModel } from "./browser-task-model.ts";
import { runBrowserTaskToolName } from "./browser-task-names.ts";
import {
  browserTaskOutputOf,
  formReportOf,
  lastHostOf,
  ownerCaptionOf,
} from "./browser-task-output.ts";
import type { BrowserTaskOutput } from "./browser-task-output.ts";
import type { BrowserTaskGoal } from "./browser-task-prompt.ts";
import type { BrowserTaskQueue } from "./browser-task-queue.ts";
import { mayHoldSiteText } from "./browser-task-result.ts";
import type { BrowserTaskResult } from "./browser-task-result.ts";
import { withChangeOfOwner, withFormToChange } from "./form-to-change.ts";
import { noHeldPage, showsFormOf } from "./held-page.ts";
import { runBrowserTask } from "./run-browser-task.ts";

export const browserTaskFailedMessage =
  "The Browser Task failed. Tell the Owner that you could not look at the site, and never answer as if you had seen it.";

const decodeSeenUrl = Schema.decodeUnknownOption(
  Schema.Struct({ url: Schema.String })
);

export const browserTaskResultSources = resultSources({
  toolName: runBrowserTaskToolName,
  inputSchema: FormTaskInput,
  sourcesOf: (_input, output) =>
    Option.match(decodeSeenUrl(output), {
      onNone: () => [],
      onSome: ({ url }) => [
        pageDestinationOf(pageHostOf(unmarkUntrustedContent(url).trim())),
      ],
    }),
});

export interface BrowserTaskToolServices extends Omit<
  RecordedToolServices,
  "eventId"
> {
  readonly browserEngine: BrowserEngine["Service"];
  readonly browserTaskQueue: BrowserTaskQueue["Service"];
  readonly reachedCostLimit: Effect.Effect<boolean>;
  readonly recordToolCost: RecordToolCost;
  readonly modelGateway: ModelGateway["Service"];
  readonly journal: Journal["Service"];
  readonly backgroundJobs: Pick<
    BackgroundJobs["Service"],
    "forms" | "pictures" | "queuePictures"
  >;
  readonly contactDetails: Pick<ContactDetails["Service"], "known">;
  readonly ownerTimeZone: Effect.Effect<Option.Option<DateTime.TimeZone.Named>>;
  readonly privateQueryRefusalOf?: PrivateQueryRefusalOf;
  readonly behavior: Pick<
    BehaviorConfig,
    | "browserLatePageWaitMillis"
    | "browserPageHoldMillis"
    | "browserTaskMaxMovesWithNothingNew"
    | "pageReadMaxCharacters"
  >;
}

export interface BrowserTaskScope {
  readonly jobId: string;
  readonly eventId: string;
  readonly deadlineAtMillis: number;
  readonly ownerWords: string;
  readonly newestWords: NewestWords;
  readonly trustLevel: () => TrustLevel;
  readonly isJobRunning: Effect.Effect<boolean>;
  readonly isJobMoneySpent: Effect.Effect<boolean>;
  readonly onMessageWaits: () => void;
  readonly sendsPictures: boolean;
  readonly preparesForms: boolean;
}

const knownUrlsOf = ({ goal, startUrl }: TaskInput) => [
  ...(startUrl === undefined ? [] : [startUrl]),
  ...urlsInText(goal),
];

const browseRequestIn =
  (
    { ownerWords }: BrowserTaskScope,
    changedByOwner: (given: TaskInput) => TaskInput
  ) =>
  (given: TaskInput): BrowseRequest => {
    const input = changedByOwner(given);
    const urlsOfOwner = urlsInText(ownerWords);
    return {
      urlsToFind: knownUrlsOf(input).filter(
        (url) => !isFoundAmong(url, urlsOfOwner)
      ),
      goalIsOwnerWords: textFoundInWords(input.goal, ownerWords),
    };
  };

const ownTextMark = "[the text for the form]";

const goalWithoutPersonalWords = Effect.fnUntraced(
  function* goalWithoutPersonalWords(
    contactDetails: BrowserTaskToolServices["contactDetails"],
    goal: string,
    { text }: FormErrand
  ) {
    const { known } = yield* contactDetails.known(contactDetailNames);
    const mask = contactDetailMaskOf(known) ?? ((words: string) => words);
    return mask(
      text === undefined ? goal : goal.replaceAll(text.trim(), ownTextMark)
    );
  },
  Effect.orDie
);

const taskGoalOf = Effect.fnUntraced(function* taskGoalOf(
  {
    ownerTimeZone,
    contactDetails,
  }: Pick<BrowserTaskToolServices, "contactDetails" | "ownerTimeZone">,
  { goal, startUrl, locale, pictures = "when_useful", form }: TaskInput,
  sendsPictures: boolean
) {
  const timeZone = yield* ownerTimeZone;
  return {
    goal:
      form === undefined
        ? goal
        : yield* goalWithoutPersonalWords(contactDetails, goal, form),
    startUrl: startUrl === undefined ? undefined : pageAddressOf(startUrl),
    locale,
    timeZone: Option.match(timeZone, {
      onNone: () => "UTC",
      onSome: DateTime.zoneToString,
    }),
    currentTime: currentTimeText(yield* DateTime.now, timeZone),
    pictures: sendsPictures ? pictures : "none",
    ...(form === undefined ? {} : { form }),
  } satisfies BrowserTaskGoal;
});

const journalTask = (
  journal: Journal["Service"],
  eventId: string,
  result: BrowserTaskResult
) =>
  journal
    .append({
      _tag: "BrowserTaskRan",
      eventId,
      host: lastHostOf(result),
      steps: result.steps,
      outcome: result.outcome,
      ...("reason" in result ? { reason: result.reason } : {}),
    })
    .pipe(
      Effect.catchCause((cause) =>
        Effect.logError("The Browser Task was not journaled", cause)
      )
    );

const reachedMoneyLimitOf = Effect.fnUntraced(function* reachedMoneyLimitOf(
  reachedCostLimit: Effect.Effect<boolean>,
  isJobMoneySpent: Effect.Effect<boolean>
) {
  if (yield* reachedCostLimit) {
    return Option.some<MoneyLimit>("cost_limit");
  }
  return (yield* isJobMoneySpent)
    ? Option.some<MoneyLimit>("job_cost_limit")
    : Option.none<MoneyLimit>();
});

interface PageToKeep extends PagePicture {
  readonly caption: string;
  readonly holdsSiteText: boolean;
}

const keptPicturesOf = (
  { pictures, queuePictures }: BrowserTaskToolServices["backgroundJobs"],
  { jobId, eventId, onMessageWaits }: BrowserTaskScope,
  { pictures: choice, form }: Pick<BrowserTaskGoal, "form" | "pictures">
) => {
  const preparesForm = form !== undefined;
  const taken: TakenPicture[] = [];

  const sendAtOnce = Effect.fnUntraced(function* sendAtOnce(picture: number) {
    if (yield* queuePictures(jobId, [{ picture }])) {
      onMessageWaits();
    }
  });

  const keep = Effect.fnUntraced(
    function* keep({ url, screenshot, caption, holdsSiteText }: PageToKeep) {
      const kept = yield* pictures.keep({
        jobId,
        takenInEventId: eventId,
        sourceEventId: `${eventId}:browser:${crypto.randomUUID()}`,
        name: `Screenshot of ${pageHostOf(url)}`,
        url,
        caption,
        holdsSiteText,
        bytes: screenshot,
      });
      if (Option.isNone(kept)) {
        return false;
      }
      taken.push(kept.value);
      if (choice === "follow") {
        yield* sendAtOnce(kept.value.pictureNumber);
      }
      return true;
    },
    Effect.catchCause((cause) =>
      Effect.logError("The screenshot was not kept", cause).pipe(
        Effect.as(false)
      )
    )
  );

  const isWorthKeeping = ({ outcome, page }: BrowserTaskResult) =>
    (taken.length === 0 && !preparesForm) ||
    page?.comment !== undefined ||
    (!preparesForm && (outcome === "blocked" || outcome === "needs_owner"));

  const keepEnd = (result: BrowserTaskResult) =>
    choice === "none" ||
    result.outcome === "failed" ||
    result.page.screenshot === undefined ||
    !isWorthKeeping(result)
      ? Effect.void
      : keep({
          url: result.page.url,
          screenshot: result.page.screenshot,
          caption: ownerCaptionOf(result),
          holdsSiteText: mayHoldSiteText(result),
        });

  return { taken, keep, keepEnd };
};

const keptFormOf = Effect.fnUntraced(function* keptFormOf(
  { forms }: Pick<BackgroundJobs["Service"], "forms">,
  { jobId, eventId }: BrowserTaskScope,
  result: BrowserTaskResult
) {
  const report = formReportOf(result);
  return report === undefined
    ? undefined
    : Option.getOrUndefined(
        yield* forms.keep({ jobId, preparedInEventId: eventId, report })
      );
}, Effect.orDie);

const lookUpDescription =
  "Look something up on a public website that needs a person's steps, such as a search field, a filter, or a date. A browser of its own does the steps and gives the exact text of the last page. It only looks: it never books, buys, signs in, or gives personal data. Use search_web or read_page when one page answers the question.";

const formDescription =
  "With form, it brings a public form to its last step for the Owner, such as a booking or a contact form, and sends nothing.";

export const browserTaskTool = (
  {
    browserEngine,
    browserTaskQueue,
    reachedCostLimit,
    recordToolCost,
    modelGateway,
    journal,
    backgroundJobs,
    contactDetails,
    ownerTimeZone,
    privateQueryRefusalOf,
    behavior,
    progress,
    redactor,
  }: BrowserTaskToolServices,
  scope: BrowserTaskScope
) => {
  const deadlineAtMillis = scope.deadlineAtMillis - attemptTimeoutMillis;
  const changedByOwner = (given: TaskInput) =>
    withChangeOfOwner(given, scope, privateQueryRefusalOf);
  return recordedTool<TaskInput, BrowserTaskOutput, ToolFailed>(
    { eventId: scope.eventId, progress, redactor },
    {
      name: runBrowserTaskToolName,
      description: scope.preparesForms
        ? `${lookUpDescription} ${formDescription}`
        : lookUpDescription,
      inputSchema: scope.preparesForms ? FormTaskInput : BrowserTaskInput,
      callClass: "Read",
      browseRequestOf: browseRequestIn(scope, changedByOwner),
      hasExternalEffect: true as const,
      failureMessage: browserTaskFailedMessage,
      work: Effect.fnUntraced(function* work(given) {
        const wanted = changedByOwner(given);
        yield* refusedWhenPrivate(wanted.goal, privateQueryRefusalOf);
        const { input, change } = yield* withFormToChange(
          backgroundJobs,
          scope,
          wanted
        );
        const task = {
          ...(yield* taskGoalOf(
            { ownerTimeZone, contactDetails },
            input,
            scope.sendsPictures
          )),
          lastPlan: change?.lastPlan,
        };
        const isWantedPage =
          change === undefined
            ? noHeldPage
            : showsFormOf({
                jobId: scope.jobId,
                forms: change.formsOnOpenPage,
                visitor: task,
              });
        const kept = keptPicturesOf(backgroundJobs, scope, task);
        const result = yield* runBrowserTask({
          task,
          knownUrls: knownUrlsOf(input),
          startsWithSiteText:
            change !== undefined || scope.trustLevel() === "untrusted",
          limits: {
            maxMovesWithNothingNew: behavior.browserTaskMaxMovesWithNothingNew,
            deadlineAtMillis,
            latePageWaitMillis: behavior.browserLatePageWaitMillis,
          },
          engine: browserEngine,
          control: {
            turn: browserTaskQueue.turn(isWantedPage),
            holdPage: (page, shows) =>
              browserTaskQueue.hold({
                jobId: scope.jobId,
                page,
                shows,
                holdMillis: behavior.browserPageHoldMillis,
                isJobRunning: scope.isJobRunning,
              }),
            closeUnlessHeld: browserTaskQueue.closeUnlessHeld,
            untilEnded: browserTaskQueue.untilEnded,
            reachedMoneyLimit: reachedMoneyLimitOf(
              reachedCostLimit,
              scope.isJobMoneySpent
            ),
            isJobRunning: scope.isJobRunning,
            whileOpen: (browser) =>
              browserTaskQueue.whileOpen({ ...browser, jobId: scope.jobId }),
            recordMachineTime: (machineMillis) =>
              recordToolCost({
                task: "browser_task",
                eventId: scope.eventId,
                costUsd: machineCostUsdOf(browserEngine.facts, machineMillis),
              }),
          },
          showPage: (page) =>
            kept.keep({
              ...page,
              caption: `${page.comment}\n${page.url}`,
              holdsSiteText: true,
            }),
          nextMove: nextMoveFromModel({
            modelGateway,
            eventId: scope.eventId,
            task,
            pageMaxCharacters: behavior.pageReadMaxCharacters,
            deadlineAtMillis,
          }),
        });
        yield* journalTask(journal, scope.eventId, result);
        yield* kept.keepEnd(result);
        const form =
          task.form === undefined
            ? undefined
            : yield* keptFormOf(backgroundJobs, scope, result);
        return browserTaskOutputOf(
          result,
          kept.taken,
          form === undefined
            ? undefined
            : { number: form, maySendForms: browserEngine.maySendForms }
        );
      }),
    }
  );
};
