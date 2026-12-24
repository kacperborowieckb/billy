import { Effect, Option } from "effect";

import { ToolFailed } from "../model-gateway/agent-tool.ts";
import type { StoredPage } from "./billy-pages.ts";
import { drawnOnPhone } from "./draw-page.ts";
import { keptPictureOf, pictureSourceIdOf } from "./make-page.ts";
import type { MakePageServices, MakingTurn } from "./make-page.ts";
import { PageRefused, refused } from "./page-refused.ts";
import { researchValueOf } from "./page-research.ts";
import type { PageResearch } from "./page-research.ts";
import type { ResearchData } from "./page-source.ts";
import { taintOfParts } from "./page-taint.ts";
import type { PageUpdate } from "./page-update.ts";

export interface StagePageUpdateServices extends MakePageServices {
  readonly stagePageUpdate: (
    jobId: string,
    update: PageUpdate
  ) => Effect.Effect<boolean>;
}

export interface UpdatingTurn extends MakingTurn {
  readonly research: PageResearch;
}

const notUpdated = (reason: string) =>
  new ToolFailed({
    message: `The page has no new result yet. ${reason} Correct it and give the data again.`,
  });

export const pageIsGoneMessage =
  "The page of this job is gone, so there is nothing to update. Finish the job, and say so in one short sentence.";

const pageToUpdate = Effect.fnUntraced(function* pageToUpdate(
  { pages }: StagePageUpdateServices,
  { updates }: PageResearch
) {
  const page =
    updates === undefined
      ? Option.none<StoredPage>()
      : yield* pages.byId(updates.pageId);
  return Option.isNone(page) || updates === undefined
    ? yield* new ToolFailed({ message: pageIsGoneMessage })
    : { page: page.value, source: updates.source };
});

const stageCheckedUpdate = Effect.fnUntraced(function* stageCheckedUpdate(
  services: StagePageUpdateServices,
  data: ResearchData,
  { research, ...turn }: UpdatingTurn
) {
  const { page, source } = yield* pageToUpdate(services, research);
  const value = yield* researchValueOf(
    research,
    { name: source, data },
    { maxBytes: services.behavior.scriptResultMaxBytes, taint: turn }
  );
  const others = (yield* services.pages.lastValuesOf(page)).filter(
    (last) => last.source !== source
  );
  const values = [...others, value];
  const drawn = yield* drawnOnPhone(
    services,
    { content: page, values },
    turn.eventId
  );
  const card = Option.isNone(drawn)
    ? Option.none<string>()
    : yield* keptPictureOf(services, page, {
        purpose: "not_shown",
        name: page.name,
        bytes: drawn.value.picture,
        sourceEventId: pictureSourceIdOf(turn),
        trustLevel: taintOfParts([page, ...values]).trustLevel,
        values,
      });
  const isStaged = yield* services.stagePageUpdate(research.jobId, {
    pageId: page.pageId,
    version: page.version,
    value,
    ...(Option.isNone(card) ? {} : { cardFileId: card.value }),
  });
  return isStaged
    ? page.pageId
    : yield* refused("The job does not run any more.");
});

export const stagePageUpdate = (
  services: StagePageUpdateServices,
  data: ResearchData,
  turn: UpdatingTurn
) =>
  stageCheckedUpdate(services, data, turn).pipe(
    Effect.mapError((failure) =>
      failure instanceof PageRefused ? notUpdated(failure.reason) : failure
    )
  );
