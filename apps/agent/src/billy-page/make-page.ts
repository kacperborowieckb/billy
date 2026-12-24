import { pageBodyDocument } from "@repo/billy-page";
import type { PageProblem } from "@repo/billy-page/drawing";
import { Array as Arr, Effect, Result } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import type { RecordToolCost } from "../model-gateway/usage-ledger.ts";
import { leastTrusted, markUntrustedContent } from "../notes/note.ts";
import type { TrustLevel } from "../notes/note.ts";
import { browserRunCostUsdOf } from "../page-read/page-read-outcome.ts";
import type { BillyPages, PageContent, PageValue } from "./billy-pages.ts";
import { pageDrawingOf } from "./page-drawing-of.ts";
import type { PagePictures } from "./page-pictures.ts";
import { readPageSource } from "./read-page-source.ts";
import type { PageSourceServices, SourceNotRead } from "./read-page-source.ts";
import { typedNumbersOf } from "./typed-numbers.ts";

export interface MakePageServices {
  readonly pages: BillyPages["Service"];
  readonly pictures: PagePictures["Service"];
  readonly sources: PageSourceServices;
  readonly recordToolCost: RecordToolCost;
  readonly recordReads: (
    recordIds: readonly string[],
    eventId: string
  ) => Effect.Effect<void>;
  readonly behavior: Pick<
    BehaviorConfig,
    "browserRunHourCostUsd" | "maxScriptRunsPerTurn" | "pageReadTimeoutMillis"
  >;
}

export interface MakingTurn {
  readonly eventId: string;
  readonly toolCallId: string;
  readonly trustLevel: TrustLevel;
}

const notStored = (reason: string) =>
  new ToolFailed({
    message: `The page is not stored, and the Owner gets no card. ${reason} Correct it and make the page again.`,
  });

const quoted = (texts: readonly string[]) =>
  texts.map((text) => JSON.stringify(text)).join(", ");

export const typedNumbersMessageOf = (numbers: readonly string[]) =>
  `The layout or a label holds ${numbers.length === 1 ? "a number" : "numbers"} that no source gave: ${quoted(numbers)}. A page shows only numbers from its sources. Put each number in a source and refer to it by name, such as {{race.day | date}}, or write the text with no digit.`;

const refuseTypedNumbers = Effect.fnUntraced(function* refuseTypedNumbers({
  layout,
  sources,
}: PageContent) {
  const numbers = yield* typedNumbersOf(layout, sources);
  if (numbers.length > 0) {
    return yield* notStored(typedNumbersMessageOf(numbers));
  }
});

const refuseManyScripts = (
  { sources }: PageContent,
  { maxScriptRunsPerTurn }: MakePageServices["behavior"]
) =>
  sources.filter(({ kind }) => kind === "script").length > maxScriptRunsPerTurn
    ? Effect.fail(
        notStored(
          `A page has at most ${maxScriptRunsPerTurn} Script sources. Return more values from one Script.`
        )
      )
    : Effect.void;

interface NamedFailure {
  readonly name: string;
  readonly read: SourceNotRead;
}

const failureLineOf = ({ name, read }: NamedFailure) => {
  const line = `Source ${name}: ${read.detail}`;
  return read.trustLevel === "untrusted" ? markUntrustedContent(line) : line;
};

const firstValuesOf = Effect.fnUntraced(function* firstValuesOf(
  services: MakePageServices,
  { sources }: PageContent,
  { eventId }: MakingTurn
) {
  const reads = yield* Effect.forEach(
    sources,
    (source) =>
      Effect.map(
        readPageSource(services.sources, source, eventId),
        (read): Result.Result<PageValue, NamedFailure> =>
          read._tag === "Read"
            ? Result.succeed({
                source: source.name,
                data: read.data,
                readAt: read.readAt,
                trustLevel: read.trustLevel,
                recordIds: read.recordIds,
              })
            : Result.fail({ name: source.name, read })
      ),
    { concurrency: "unbounded" }
  );
  const [values, failures] = Arr.separate(reads);
  if (failures.length > 0) {
    yield* services.recordReads(
      failures.flatMap(({ read }) => read.recordIds),
      eventId
    );
    return yield* notStored(failures.map(failureLineOf).join("\n"));
  }
  return values;
});

const problemWords: Readonly<Record<PageProblem["kind"], string>> = {
  unknown_value: "no source gives the value",
  wrong_type: "the value has the wrong type for its place",
  unknown_part: "the kit has no such part",
  missing_name: "the part needs a label or an alt",
};

const refuseLayoutProblems = (problems: readonly PageProblem[]) =>
  problems.length === 0
    ? Effect.void
    : Effect.fail(
        notStored(
          `The layout has problems: ${problems.map(({ kind, at }) => `${problemWords[kind]} (${JSON.stringify(at)})`).join("; ")}.`
        )
      );

interface ReadPage {
  readonly content: PageContent;
  readonly values: readonly PageValue[];
}

const drawnPicture = Effect.fnUntraced(function* drawnPicture(
  services: MakePageServices,
  { content, values }: ReadPage,
  { eventId }: MakingTurn
) {
  const document = pageBodyDocument(
    pageDrawingOf(content, values, yield* services.sources.ownerTimeZone)
  );
  const drawn = yield* services.pictures
    .draw({
      document,
      timeoutMillis: services.behavior.pageReadTimeoutMillis,
    })
    .pipe(Effect.result);
  const { browserMillis } = Result.isSuccess(drawn)
    ? drawn.success
    : drawn.failure;
  if (browserMillis > 0) {
    yield* services.recordToolCost({
      task: "page_picture",
      eventId,
      costUsd: browserRunCostUsdOf(browserMillis, services.behavior),
    });
  }
  if (Result.isFailure(drawn)) {
    yield* Effect.logWarning("The picture of a page was not drawn", {
      reason: drawn.failure.reason,
    });
    return;
  }
  yield* refuseLayoutProblems(drawn.success.problems);
  return drawn.success.picture;
});

export const makePage = Effect.fnUntraced(function* makePage(
  services: MakePageServices,
  content: PageContent,
  turn: MakingTurn
) {
  yield* refuseTypedNumbers(content);
  yield* refuseManyScripts(content, services.behavior);
  const values = yield* firstValuesOf(services, content, turn);
  const picture = yield* drawnPicture(services, { content, values }, turn);
  const trustLevel = leastTrusted([
    turn.trustLevel,
    ...values.map((value) => value.trustLevel),
  ]);
  const page = yield* services.pages.store({
    ...content,
    trustLevel,
    sourceEventId: turn.eventId,
    values,
  });
  if (picture !== undefined) {
    yield* services.pages.keepCardPicture({
      ...page,
      name: content.name,
      bytes: picture,
      trustLevel,
      sourceEventId: `${turn.eventId}:page:${turn.toolCallId}`,
      recordIds: [...new Set(values.flatMap(({ recordIds }) => recordIds))],
    });
  }
  return page;
});
