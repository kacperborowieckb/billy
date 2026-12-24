import { Effect, Option } from "effect";

import { isFoundAmong } from "../approval/found-urls.ts";
import type { TurnTrust } from "../approval/turn-trust.ts";
import type { BackgroundJob } from "../background-job/background-job-row.ts";
import { maySuggestWatch } from "../goal-watch/watch-suggestion.ts";
import { jobHasUsage } from "../model-gateway/usage-of-jobs.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import type { OwnerMessageToolServices } from "../personal-agent/owner-message-tool-services.ts";
import type { PrivateQueryRefusalOf } from "../web-search/private-query-refusal.ts";
import { webSearchDestination } from "../web-search/web-search-names.ts";
import type { GoalJobFinish } from "./finish-goal-job-tool.ts";
import { refusalOfAnswer } from "./goal-answer.ts";
import { goalLinesOf } from "./goal-job-context.ts";
import type { GoalWork } from "./goal-work.ts";
import {
  holdsPrivateText,
  privateQueryRefusal,
} from "./private-query-words.ts";

export interface GoalTurn {
  readonly goalPlanId: string;
  readonly work: GoalWork;
  readonly offersWatch: boolean;
  readonly lines: readonly string[];
  readonly hasSearchedWeb: Effect.Effect<boolean>;
  readonly privateQueryRefusalOf: PrivateQueryRefusalOf;
}

export const goalTurnOf = Effect.fnUntraced(function* goalTurnOf(
  services: OwnerMessageToolServices,
  job: Pick<BackgroundJob, "jobId" | "startContext" | "subjectId">
) {
  const work = Option.getOrUndefined(job.startContext)?.goalWork;
  const { subjectId } = job;
  if (work === undefined || subjectId === null) {
    return;
  }
  const offersWatch =
    work.kind === "research" && (yield* maySuggestWatch(services, subjectId));
  const lines = yield* goalLinesOf(services, job, { offersWatch });
  const known = {
    privateWords: work.privateWords,
    knownText: [
      ...lines,
      ...(yield* services.goalHelps.all)
        .filter(({ goalPlanId }) => goalPlanId === subjectId)
        .map(({ text }) => text),
    ].join("\n"),
  };
  const { database } = yield* AgentStorage;
  return {
    goalPlanId: subjectId,
    work,
    offersWatch,
    lines,
    hasSearchedWeb: jobHasUsage(database, job.jobId, "web_search").pipe(
      Effect.orDie
    ),
    privateQueryRefusalOf: (query) =>
      holdsPrivateText(query, known)
        ? Option.some(privateQueryRefusal)
        : Option.none(),
  } satisfies GoalTurn;
});

export const goalFinishOf = (
  { work, offersWatch, hasSearchedWeb }: GoalTurn,
  trust: TurnTrust,
  urlsOfJob: readonly string[]
): GoalJobFinish => ({
  kind: work.kind,
  offersWatch,
  refusalOf: (answer) =>
    hasSearchedWeb.pipe(
      Effect.map((hasSearched) =>
        refusalOfAnswer(
          {
            usedWeb:
              hasSearched ||
              trust.sourceConnections().includes(webSearchDestination),
            isKnownUrl: (url) =>
              trust.isFoundUrl(url) || isFoundAmong(url, urlsOfJob),
          },
          answer
        )
      )
    ),
});
