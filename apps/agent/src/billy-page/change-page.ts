import { Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import type { BillyPagesCall } from "./billy-pages-input.ts";
import type { BillyPages, StoredPage } from "./billy-pages.ts";
import { withLaterWords } from "./later-words.ts";
import type { LaterWords } from "./later-words.ts";
import { placesOfNoItem, withoutItemsAt } from "./leave-out.ts";
import {
  checkedVersionOf,
  keptPictureOf,
  lostResultMessageOf,
  pictureSourceIdOf,
} from "./make-page.ts";
import type {
  DeclaredPage,
  KeptSource,
  MakePageServices,
  MakingTurn,
} from "./make-page.ts";
import type { PageChange } from "./page-changes.ts";
import { PageRefused, refused } from "./page-refused.ts";
import { isResearch } from "./page-source.ts";
import type { FrozenSource, KeptSourceName } from "./page-source.ts";
import type { PageValue } from "./page-value.ts";
import { showsSamePage } from "./shows-same-page.ts";

export interface ChangeRequest extends Pick<
  BillyPagesCall,
  "layout" | "locale" | "name" | "sources"
> {
  readonly page: StoredPage;
  readonly request: string;
}

export interface ChangePageServices extends MakePageServices {
  readonly behavior: MakePageServices["behavior"] &
    Pick<BehaviorConfig, "jobEarlierOwnerMessages">;
}

export interface ChangingTurn extends MakingTurn {
  readonly toolCallId: string;
  readonly laterWords: LaterWords | undefined;
  readonly recordUndo: (change: PageChange) => Effect.Effect<void>;
}

export const changeAgainText =
  "Correct all of it and change the page again now, in this Turn. The Owner already asked for the change, so do not reply first, and do not ask them if you may try again. A refused try does not show that a page cannot do it: do not say so, and do not offer a new page in its place. When a value belongs to the things that a list already has, put it into that list, with also in the query or with one Script that returns one list, and not into a second list.";

const notChanged = (reason: string) =>
  new ToolFailed({
    message: `The page is not changed. ${reason} ${changeAgainText}`,
  });

export const pageChangedMeanwhileMessage =
  "The page changed while this change was made, so the change is not stored. Read the page again, and then change it.";

export const nothingToChangeMessage =
  "Nothing changed. op change needs at least one of name, locale, layout, and sources.";

export const samePageMessage =
  "The page would look the same as before, so nobody looked at it and no repair is used. The layout is the one that is stored, and no source that it shows is different. Send the new layout, and name each new value in it. For the card with the page as it is, use op send.";

export const twoResultsMessage =
  "A page has at most one source of the kind research. Give the new result, or keep the old one.";

const unknownSourceMessageOf = (
  name: string,
  sources: readonly FrozenSource[]
) =>
  `The page has no source ${JSON.stringify(name)} to keep. Its sources: ${sources.map((source) => source.name).join(", ")}.`;

const leftOutOf = (
  value: PageValue,
  leaveOut: readonly string[]
): Effect.Effect<PageValue, PageRefused> => {
  const unknown = placesOfNoItem(value.data, leaveOut);
  return unknown.length === 0
    ? Effect.succeed({ ...value, data: withoutItemsAt(value.data, leaveOut) })
    : Effect.fail(
        refused(
          `leaveOut names ${unknown.map((place) => JSON.stringify(place)).join(", ")}, and the result has no item there. The first item of books is books.0.`
        )
      );
};

interface ChangeOfResearch {
  readonly toolCallId: string;
  readonly laterWords: LaterWords | undefined;
  readonly maxLaterWords: number;
}

interface KeptOfPage {
  readonly source: FrozenSource;
  readonly value: PageValue | undefined;
  readonly leaveOut: readonly string[];
  readonly change: ChangeOfResearch;
}

const keptSourceOf = Effect.fnUntraced(function* keptSourceOf({
  source,
  value,
  leaveOut,
  change: { toolCallId, laterWords, maxLaterWords },
}: KeptOfPage) {
  const { name, label, kind } = source;
  if (kind !== "research") {
    return leaveOut.length > 0
      ? yield* refused(
          `leaveOut takes items only out of a source of the kind research. Change the declaration of ${name} instead.`
        )
      : ({
          kind: "kept",
          name,
          label,
          source,
          value: kind === "service" ? value : undefined,
        } satisfies KeptSource);
  }
  if (value === undefined) {
    return yield* refused(lostResultMessageOf(name));
  }
  return {
    kind: "kept",
    name,
    label,
    source: {
      ...withLaterWords(source, laterWords, maxLaterWords),
      ...(leaveOut.length === 0 ? {} : { cutInCall: toolCallId }),
    },
    value: yield* leftOutOf(value, leaveOut),
  } satisfies KeptSource;
});

const isResearchOfVersion = (source: DeclaredPage["sources"][number]) =>
  (source.kind === "kept" ? source.source.kind : source.kind) === "research";

const sourcesOf = Effect.fnUntraced(function* sourcesOf(
  { page, sources: declared }: ChangeRequest,
  values: readonly PageValue[],
  change: ChangeOfResearch
) {
  const keep = ({ name, leaveOut = [] }: Omit<KeptSourceName, "kind">) => {
    const source = page.sources.find((stored) => stored.name === name);
    return source === undefined
      ? Effect.fail(refused(unknownSourceMessageOf(name, page.sources)))
      : keptSourceOf({
          source,
          value: values.find((last) => last.source === name),
          leaveOut,
          change,
        });
  };
  const sources = yield* Effect.forEach(
    declared ??
      page.sources.map(({ name }) => ({ kind: "kept" as const, name })),
    (source): Effect.Effect<DeclaredPage["sources"][number], PageRefused> =>
      source.kind === "kept" ? keep(source) : Effect.succeed(source)
  );
  return sources.filter(isResearchOfVersion).length > 1
    ? yield* refused(twoResultsMessage)
    : sources;
});

const resultsOf = (page: StoredPage, values: readonly PageValue[]) => {
  const names = page.sources.filter(isResearch).map(({ name }) => name);
  return values.filter(({ source }) => names.includes(source));
};

const changesNothing = ({ name, locale, layout, sources }: BillyPagesCall) =>
  [name, locale, layout, sources].every((part) => part === undefined);

export const refuseChangeOfNothing = Effect.fnUntraced(
  function* refuseChangeOfNothing(
    pages: Pick<BillyPages["Service"], "byId">,
    call: BillyPagesCall
  ) {
    if (call.op !== "change") {
      return;
    }
    if (changesNothing(call)) {
      return yield* new ToolFailed({ message: nothingToChangeMessage });
    }
    const page =
      call.pageId === undefined
        ? Option.none<StoredPage>()
        : yield* pages.byId(call.pageId);
    if (Option.isSome(page) && showsSamePage(page.value, call)) {
      return yield* notChanged(samePageMessage);
    }
  }
);

const changeCheckedPage = Effect.fnUntraced(function* changeCheckedPage(
  services: ChangePageServices,
  asked: ChangeRequest,
  { laterWords, recordUndo, ...turn }: ChangingTurn
) {
  const { page, request } = asked;
  const lastValues = yield* services.pages.lastValuesOf(page);
  const { content, values, picture, taint } = yield* checkedVersionOf(
    services,
    {
      request,
      name: asked.name ?? page.name,
      locale: asked.locale ?? page.locale,
      layout: asked.layout ?? page.layout,
      sources: yield* sourcesOf(asked, lastValues, {
        toolCallId: turn.toolCallId,
        laterWords,
        maxLaterWords: services.behavior.jobEarlierOwnerMessages,
      }),
    },
    { ...turn, changes: page }
  );
  const changed = yield* services.pages.change(
    { ...page, results: resultsOf(page, lastValues) },
    { ...content, ...taint, sourceEventId: turn.eventId, values },
    recordUndo
  );
  if (Option.isNone(changed)) {
    return yield* new ToolFailed({ message: pageChangedMeanwhileMessage });
  }
  yield* keptPictureOf(services, changed.value, {
    purpose: "card",
    name: content.name,
    bytes: picture,
    sourceEventId: pictureSourceIdOf(turn),
    trustLevel: taint.trustLevel,
    values,
  });
  const { pageId, version } = changed.value;
  return { pageId, version };
});

export const changePage = (...change: Parameters<typeof changeCheckedPage>) =>
  changeCheckedPage(...change).pipe(
    Effect.mapError((failure) =>
      failure instanceof PageRefused ? notChanged(failure.reason) : failure
    )
  );
