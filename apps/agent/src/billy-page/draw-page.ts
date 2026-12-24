import { pageBodyDocument } from "@repo/billy-page";
import type { PageProblem } from "@repo/billy-page/drawing";
import { Effect, Option, Result } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { Files } from "../file/files.ts";
import type { RecordToolCost } from "../model-gateway/usage-ledger.ts";
import { browserRunCostUsdOf } from "../page-read/page-read-outcome.ts";
import type { PageContent } from "./billy-pages.ts";
import { pageDrawingOf } from "./page-drawing-of.ts";
import type { PageNotDrawn } from "./page-not-drawn.ts";
import type {
  DrawnPage,
  PagePictureRequest,
  PagePictures,
} from "./page-pictures.ts";
import { refused } from "./page-refused.ts";
import { recordIdsOfParts, taintOfParts, textForModel } from "./page-taint.ts";
import type { PageValue } from "./page-value.ts";
import type { PageSourceServices } from "./read-page-source.ts";
import { withPicturesOfResearch } from "./research-pictures.ts";

export interface DrawingCost {
  readonly recordToolCost: RecordToolCost;
  readonly behavior: Pick<BehaviorConfig, "browserRunHourCostUsd">;
}

export interface DrawPageServices extends DrawingCost {
  readonly files: Pick<Files["Service"], "byId" | "bytesOf">;
  readonly pictures: PagePictures["Service"];
  readonly sources: Pick<PageSourceServices, "ownerTimeZone">;
  readonly recordReads: (
    recordIds: readonly string[],
    eventId: string
  ) => Effect.Effect<void>;
  readonly behavior: Pick<
    BehaviorConfig,
    "browserRunHourCostUsd" | "pageReadTimeoutMillis"
  >;
}

const problemWords: Readonly<Record<PageProblem["kind"], string>> = {
  unknown_value: "no source gives the value",
  wrong_type: "the value has the wrong type for its place",
  unknown_part: "the kit has no such part",
  missing_name: "the part needs a label or an alt",
};

export interface ReadPage {
  readonly content: PageContent;
  readonly values: readonly PageValue[];
}

const refuseLayoutProblems = Effect.fnUntraced(function* refuseLayoutProblems(
  services: DrawPageServices,
  { problems, values }: Pick<ReadPage, "values"> & Pick<DrawnPage, "problems">,
  eventId: string
) {
  if (problems.length === 0) {
    return;
  }
  yield* services.recordReads(recordIdsOfParts(values), eventId);
  const found = problems
    .map(({ kind, at }) => `${problemWords[kind]} (${JSON.stringify(at)})`)
    .join("; ");
  return yield* refused(
    `The layout has problems: ${textForModel(found, taintOfParts(values))}.`
  );
});

export const drawnAndPaid = Effect.fnUntraced(function* drawnAndPaid<
  Drawn extends { readonly browserMillis: number },
>(
  { behavior, recordToolCost }: DrawingCost,
  draw: Effect.Effect<Drawn, PageNotDrawn>,
  eventId: string
) {
  const drawn = yield* Effect.result(draw);
  const { browserMillis } = Result.isSuccess(drawn)
    ? drawn.success
    : drawn.failure;
  if (browserMillis > 0) {
    yield* recordToolCost({
      task: "page_picture",
      eventId,
      costUsd: browserRunCostUsdOf(browserMillis, behavior),
    });
  }
  if (Result.isFailure(drawn)) {
    yield* Effect.logWarning("A page was not drawn", {
      reason: drawn.failure.reason,
    });
  }
  return Result.getSuccess(drawn);
});

export const drawPicture = (
  services: DrawPageServices,
  request: Omit<PagePictureRequest, "timeoutMillis">,
  eventId: string
) =>
  drawnAndPaid(
    services,
    services.pictures.draw({
      ...request,
      timeoutMillis: services.behavior.pageReadTimeoutMillis,
    }),
    eventId
  );

export interface PageOnPhone extends Pick<DrawnPage, "height" | "picture"> {
  readonly document: string;
}

export const drawnOnPhone = Effect.fnUntraced(function* drawnOnPhone(
  services: DrawPageServices,
  { content, values }: ReadPage,
  eventId: string
) {
  const document = pageBodyDocument(
    pageDrawingOf(
      content,
      yield* withPicturesOfResearch(services.files, content.sources, values),
      yield* services.sources.ownerTimeZone
    )
  );
  const drawn = yield* drawPicture(services, { document }, eventId);
  if (Option.isNone(drawn)) {
    return Option.none<PageOnPhone>();
  }
  const { height, picture, problems } = drawn.value;
  yield* refuseLayoutProblems(services, { problems, values }, eventId);
  return Option.some<PageOnPhone>({ document, height, picture });
});
