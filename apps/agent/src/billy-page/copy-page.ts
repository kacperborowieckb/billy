import { pageCopyDocument } from "@repo/billy-page";
import type { PageDrawing } from "@repo/billy-page/drawing";
import type { PageCopyForm } from "@repo/contracts/billy-page";
import { Data, DateTime, Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { WindowStatus } from "../cost-limit/cost-limit-status.ts";
import { charactersThatNoFilenameHolds } from "../file/file-name.ts";
import type { FileKind } from "../file/file.ts";
import type { Files } from "../file/files.ts";
import type { RecordToolCost } from "../model-gateway/usage-ledger.ts";
import { isoDayOf, localMinuteOf } from "../time/local-time.ts";
import type { BillyPages, StoredPage } from "./billy-pages.ts";
import { drawnAndPaid } from "./draw-page.ts";
import { csvOf } from "./page-csv.ts";
import { pageDrawingOf } from "./page-drawing-of.ts";
import { newCopyEventIdOf } from "./page-files.ts";
import type { PageNotDrawn } from "./page-not-drawn.ts";
import type { PagePictures } from "./page-pictures.ts";
import { recordIdsOfParts, taintOfParts } from "./page-taint.ts";
import type { PageValue } from "./page-value.ts";
import { withPicturesOfResearch } from "./research-pictures.ts";

export const copyFailedText = "I could not make the copy. Try again.";

export const noTableText =
  "This page has no table, so I cannot make a CSV of it. A PDF or a picture works.";

export const pageChangedText =
  "The page changed while I made the copy. Open it again, and then share it.";

const costLimitText = ({ window, resetsAtText }: WindowStatus) =>
  `The ${window} cost limit is reached, so I cannot make a copy now. It resets at ${resetsAtText}.`;

export class PageNotCopied extends Data.TaggedError("PageNotCopied")<{
  readonly ownerText: string;
}> {}

export interface CopyPageServices {
  readonly pages: BillyPages["Service"];
  readonly files: Pick<Files["Service"], "byId" | "bytesOf">;
  readonly pictures: PagePictures["Service"];
  readonly ownerTimeZone: Effect.Effect<Option.Option<DateTime.TimeZone.Named>>;
  readonly reachedCostLimit: Effect.Effect<Option.Option<WindowStatus>>;
  readonly recordToolCost: RecordToolCost;
  readonly behavior: Pick<
    BehaviorConfig,
    "browserRunHourCostUsd" | "pageReadTimeoutMillis"
  >;
}

export interface CopyRequest {
  readonly page: StoredPage;
  readonly values: readonly PageValue[];
  readonly problems: Readonly<Record<string, string>>;
  readonly form: PageCopyForm;
  readonly eventId: string;
}

interface CopyContent {
  readonly bytes: Uint8Array;
  readonly text: string;
}

const copyFiles: Readonly<
  Record<
    PageCopyForm,
    {
      readonly kind: FileKind;
      readonly mediaType: string;
      readonly extension: string;
    }
  >
> = {
  pdf: { kind: "pdf", mediaType: "application/pdf", extension: "pdf" },
  picture: { kind: "photo", mediaType: "image/png", extension: "png" },
  csv: { kind: "text", mediaType: "text/csv", extension: "csv" },
};

const spreadsheetUtf8Mark = "\uFEFF";

const filenameOf = (name: string, day: string, form: PageCopyForm) =>
  `${name.replaceAll(charactersThatNoFilenameHolds, " ").trim()} ${day}.${copyFiles[form].extension}`;

const withProblems = (
  drawing: PageDrawing,
  problems: Readonly<Record<string, string>>
): PageDrawing => ({
  ...drawing,
  sources: Object.fromEntries(
    Object.entries(drawing.sources).map(([name, source]) => {
      const problem = problems[name];
      return [name, problem === undefined ? source : { ...source, problem }];
    })
  ),
});

const csvContentOf = (
  drawing: PageDrawing,
  tables: Parameters<typeof csvOf>[0],
  timeZone: DateTime.TimeZone
): CopyContent => {
  const text = csvOf(
    tables,
    Object.values(drawing.sources).map(({ label, readAt, problem = "" }) => ({
      label,
      readAt:
        readAt === ""
          ? ""
          : localMinuteOf(DateTime.makeUnsafe(readAt), timeZone),
      problem,
    })),
    drawing.timeZone
  );
  return {
    text,
    bytes: new TextEncoder().encode(`${spreadsheetUtf8Mark}${text}`),
  };
};

const drawnContent = Effect.fnUntraced(function* drawnContent(
  services: CopyPageServices,
  { page, form, eventId }: CopyRequest,
  { drawing, timeZone }: { drawing: PageDrawing; timeZone: DateTime.TimeZone }
) {
  const { pictures, behavior } = services;
  const request = {
    document: pageCopyDocument(drawing, form === "pdf" ? "pdf" : "picture"),
    timeoutMillis: behavior.pageReadTimeoutMillis,
  };
  const drawnWith = <Drawn extends { readonly browserMillis: number }>(
    draw: Effect.Effect<Drawn, PageNotDrawn>
  ) =>
    drawnAndPaid(services, draw, eventId).pipe(
      Effect.flatMap(Effect.fromOption),
      Effect.mapError(() => new PageNotCopied({ ownerText: copyFailedText }))
    );
  switch (form) {
    case "pdf": {
      const { bytes } = yield* drawnWith(pictures.print(request));
      return { bytes, text: page.name };
    }
    case "picture": {
      const { bytes } = yield* drawnWith(pictures.drawWholePage(request));
      return { bytes, text: page.name };
    }
    case "csv": {
      const { tables } = yield* drawnWith(pictures.readTables(request));
      return tables.length === 0
        ? yield* new PageNotCopied({ ownerText: noTableText })
        : csvContentOf(drawing, tables, timeZone);
    }
    default: {
      return form satisfies never;
    }
  }
});

export const copyPage = Effect.fnUntraced(function* copyPage(
  services: CopyPageServices,
  request: CopyRequest
) {
  const { page, values, problems, form, eventId } = request;
  const reached = yield* services.reachedCostLimit;
  if (Option.isSome(reached)) {
    return yield* new PageNotCopied({
      ownerText: costLimitText(reached.value),
    });
  }
  const ownerZone = yield* services.ownerTimeZone;
  const timeZone = Option.getOrElse(ownerZone, () =>
    DateTime.zoneMakeNamedUnsafe("UTC")
  );
  const drawing = withProblems(
    pageDrawingOf(
      page,
      yield* withPicturesOfResearch(services.files, page.sources, values),
      ownerZone
    ),
    problems
  );
  const { bytes, text }: CopyContent = yield* drawnContent(services, request, {
    drawing,
    timeZone,
  });
  const { kind, mediaType } = copyFiles[form];
  const kept = yield* services.pages.keepFile(page, {
    purpose: "copy",
    kind,
    mediaType,
    name: filenameOf(page.name, isoDayOf(yield* DateTime.now, timeZone), form),
    text,
    bytes,
    trustLevel: taintOfParts([page, ...values]).trustLevel,
    sourceEventId: newCopyEventIdOf(eventId),
    recordIds: recordIdsOfParts(values),
  });
  return Option.isNone(kept)
    ? yield* new PageNotCopied({ ownerText: pageChangedText })
    : { file: kept.value, bytes };
});
