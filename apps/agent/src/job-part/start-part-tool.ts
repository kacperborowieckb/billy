import { Effect, Option, Schema } from "effect";

import { noDecidingValues } from "../approval/deciding-values.ts";
import type { BackgroundJobs } from "../background-job/background-jobs.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { checkPartBrief } from "../part-brief/part-brief-check.ts";
import type { PartBriefFacts } from "../part-brief/part-brief-check.ts";
import { withPlainSpaces } from "../part-brief/quotes-of-text.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { RecordedToolServices } from "../personal-agent/recorded-tool.ts";
import { changingNothing } from "../receipt/tool-change.ts";
import type { PrivateQueryRefusalOf } from "../web-search/private-query-refusal.ts";
import { maxWebSearchQueryCharacters } from "../web-search/web-search.ts";
import type { PartStartOutcome } from "./job-parts.ts";
import { startPartToolName } from "./part-values.ts";

export const partCardLineOf = (brief: string) => `Search the web: ${brief}`;

export const neverSentBriefMessage =
  "The brief holds an email address, a phone number, or a secret, and that text never goes to the web. No search started. Write a brief without it.";

export const unreadableBriefMessage =
  "The brief holds characters that the Owner cannot see. No search started. Write a brief in plain text.";

export const uncheckedBriefMessage =
  "This brief needs the tap of the Owner, and no tap came. No search started.";

export const jobEndedMessage = "The job ended, so no search started.";

export const tooManyPartsMessage = (mostOpenParts: number) =>
  `${mostOpenParts} searches of this job run or wait for a tap already, and that is the most. End the step with keep_working, and start this one after a result came.`;

export const partStartedNotice =
  "The search runs after this step, and no other text of the job goes with it. End the step with keep_working: the next step starts when the results are there and shows them.";

const startPartFailedMessage =
  "The search did not start. Try it again, or finish with what you have.";

const Brief = Schema.String.pipe(
  Schema.check(
    Schema.isPattern(/\S/u),
    Schema.isMaxLength(maxWebSearchQueryCharacters)
  ),
  Schema.annotate({
    description:
      "What to find on the web, as one short text. The search sees only this text, and nothing of the job. An exact quote of the words of the Owner starts at once. Each other text waits for the tap of the Owner, who sees exactly this text. So quote the Owner when their words are enough, and never put in more private details than the search needs. Never put in an email address or a phone number.",
  })
);

const ShownStartPartInput = Schema.Struct({ brief: Brief });

const StoredStartPartInput = Schema.Struct({
  brief: Brief,
  waitsForTap: Schema.optionalKey(Schema.Boolean),
});

type StartPartInput = typeof StoredStartPartInput.Type;

interface StartPartOutput extends Record<string, string> {
  readonly started: string;
  readonly notice: string;
}

export interface StartPartToolServices extends RecordedToolServices {
  readonly backgroundJobs: Pick<BackgroundJobs["Service"], "parts">;
  readonly behavior: Pick<BehaviorConfig, "maxRunningBackgroundJobs">;
  readonly privateQueryRefusalOf?: PrivateQueryRefusalOf;
}

export interface PartStartScope {
  readonly jobId: string;
  readonly stepNumber: number;
  readonly briefFacts?: Effect.Effect<PartBriefFacts> | undefined;
}

const invisibleCharacterPattern =
  /[\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Default_Ignorable_Code_Point}]/u;

const refusalMessages: Readonly<
  Record<Exclude<PartStartOutcome, "Started">, (most: number) => string>
> = {
  JobEnded: () => jobEndedMessage,
  TooManyOpen: tooManyPartsMessage,
};

const refusedWith = (message: string) =>
  Effect.fail(new ToolFailed({ message }));

export const startPartTool = (
  {
    backgroundJobs,
    behavior,
    privateQueryRefusalOf = Option.none,
    ...services
  }: StartPartToolServices,
  { jobId, stepNumber, briefFacts }: PartStartScope
) => {
  const { parts } = backgroundJobs;
  const mostOpenParts = behavior.maxRunningBackgroundJobs;

  const decisionOf = (brief: string) =>
    briefFacts === undefined
      ? Effect.succeed("ask_for_tap" as const)
      : briefFacts.pipe(
          Effect.map((facts) => {
            const { decision } = checkPartBrief(brief, facts);
            return decision === "start" &&
              Option.isSome(privateQueryRefusalOf(brief))
              ? "ask_for_tap"
              : decision;
          })
        );

  const checkedInputOf = Effect.fnUntraced(function* checkedInputOf(
    input: StartPartInput
  ) {
    const brief = withPlainSpaces(input.brief);
    if (invisibleCharacterPattern.test(brief)) {
      return yield* refusedWith(unreadableBriefMessage);
    }
    const decision = yield* decisionOf(brief);
    return decision === "refuse"
      ? yield* refusedWith(neverSentBriefMessage)
      : { brief, waitsForTap: decision === "ask_for_tap" };
  });

  const withRoom = (input: StartPartInput) =>
    parts.openCount(jobId).pipe(
      Effect.orDie,
      Effect.flatMap((open) =>
        open < mostOpenParts
          ? Effect.succeed(input)
          : refusedWith(tooManyPartsMessage(mostOpenParts))
      )
    );

  return recordedTool<StartPartInput, StartPartOutput, unknown>(services, {
    name: startPartToolName,
    description:
      "Look something up on the web in a separate search that knows nothing of this job. It searches, reads pages, and uses a browser, and its result comes back to this job. It works also after this job read private text, when search_web and run_browser_task are closed. Several can run at the same time. The searches start when you end the step with keep_working, and the next step gets their results.",
    inputSchema: StoredStartPartInput,
    shownInputSchema: ShownStartPartInput,
    callClass: "Read",
    callClassOfInput: ({ waitsForTap }) =>
      waitsForTap === true ? "AlwaysAsk" : "Read",
    decidingValues: () => noDecidingValues(),
    chosenInputOf: checkedInputOf,
    resolve: withRoom,
    change: changingNothing,
    approvalSummary: ({ brief }) => partCardLineOf(brief),
    failureMessage: startPartFailedMessage,
    work: Effect.fnUntraced(function* work(
      { brief },
      { toolCallId, ownerApproval }
    ) {
      if (
        ownerApproval === undefined &&
        (yield* decisionOf(brief)) !== "start"
      ) {
        return yield* refusedWith(uncheckedBriefMessage);
      }
      const outcome = yield* parts.start({
        jobId,
        stepNumber,
        toolCallId,
        brief,
        mostOpenParts,
      });
      return outcome === "Started"
        ? { started: brief, notice: partStartedNotice }
        : yield* refusedWith(refusalMessages[outcome](mostOpenParts));
    }),
  });
};
