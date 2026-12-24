import type { PageUpdateState } from "@repo/contracts/billy-page";
import { Effect, Option } from "effect";

import { BackgroundJobs } from "../background-job/background-jobs.ts";
import { startJob } from "../background-job/start-job.ts";
import type { JobRefusal } from "../background-job/start-job.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { WindowStatus } from "../cost-limit/cost-limit-status.ts";
import { reachedCostLimit } from "../personal-agent/owner-cost-limit-gate.ts";
import { pageUpdateEventPrefix } from "./billy-page-values.ts";
import { BillyPages } from "./billy-pages.ts";
import type { StoredPage } from "./billy-pages.ts";
import { isResearch } from "./page-source.ts";
import type { FrozenResearch } from "./page-source.ts";
import { textForModel } from "./page-taint.ts";
import type { PageValue } from "./page-value.ts";

export const noNewResultProblem = "The last Update brought no new result.";

const running: PageUpdateState = { status: "running" };

const ready: PageUpdateState = { status: "ready" };

export const pageUpdateStateOf = Effect.fnUntraced(function* pageUpdateStateOf(
  page: Pick<StoredPage, "pageId" | "sources">,
  values: readonly PageValue[]
) {
  const research = page.sources.find(isResearch);
  if (research === undefined) {
    return;
  }
  const last = yield* (yield* BackgroundJobs).lastOfSubject(page.pageId);
  if (Option.isNone(last)) {
    return ready;
  }
  const { status, startedAt } = last.value;
  if (status === "running") {
    return running;
  }
  const found = values.find(({ source }) => source === research.name);
  return found !== undefined && found.readAt < startedAt
    ? { ...ready, problem: noNewResultProblem }
    : ready;
});

const startPartsOf = (pageId: string, research: FrozenResearch) => {
  const { name, fields, request, madeWith, laterWords, cutInCall } = research;
  const { goal: _goal, askedInEventId: _asked, ...asked } = request;
  return {
    data: {
      ...asked,
      pageUpdate: {
        pageId,
        source: name,
        fields: textForModel(fields, {
          trustLevel: madeWith.trustLevel,
          readUntrustedFileText: madeWith.gotUntrustedFileText,
        }),
        ...(laterWords === undefined ? {} : { laterWords }),
        ...(cutInCall === undefined ? {} : { cutInCall }),
      },
    },
    trust: madeWith,
    recordIds: request.fileIds,
  };
};

const costLimitProblem = ({ window, resetsAtText }: WindowStatus) =>
  `The ${window} cost limit is reached, so I cannot look again now. You can update after ${resetsAtText}.`;

const refusalProblem = (
  reason: Exclude<JobRefusal, "already_running">,
  { maxRunningBackgroundJobs }: BehaviorConfig
) =>
  reason === "no_free_place"
    ? `${maxRunningBackgroundJobs} jobs run already, so I cannot look again now. Try again when one ends.`
    : "I could not start the Update. Try again later.";

export const updatePage = Effect.fnUntraced(function* updatePage(
  pageId: string,
  behavior: BehaviorConfig
) {
  const page = yield* (yield* BillyPages).byId(pageId);
  const research = Option.flatMap(page, ({ sources }) =>
    Option.fromUndefinedOr(sources.find(isResearch))
  );
  if (Option.isNone(page) || Option.isNone(research)) {
    return Option.none<PageUpdateState>();
  }
  const reached = yield* reachedCostLimit(behavior);
  if (reached !== undefined) {
    return Option.some<PageUpdateState>({
      ...ready,
      problem: costLimitProblem(reached),
    });
  }
  const { goal, askedInEventId } = research.value.request;
  const started = yield* startJob(
    {
      subject: { origin: "owner_message", page: { pageId, goal } },
      startEventId: `${pageUpdateEventPrefix}${crypto.randomUUID()}`,
      askedInEventId,
      ...startPartsOf(pageId, research.value),
    },
    behavior
  ).pipe(
    Effect.as(running),
    Effect.catchTag("JobRefused", ({ reason }) =>
      Effect.succeed<PageUpdateState>(
        reason === "already_running"
          ? running
          : { ...ready, problem: refusalProblem(reason, behavior) }
      )
    )
  );
  return Option.some(started);
});
