import type {
  CurrentPageSource,
  CurrentPageSourceRequest,
  LastPageValues,
} from "@repo/contracts/billy-page";
import { Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { Files } from "../file/files.ts";
import { Journal } from "../journal/journal.ts";
import { Notes } from "../notes/notes.ts";
import { scriptRunSnapshot } from "../personal-agent/agent-tool-services.ts";
import { OwnerPreferences } from "../preferences/owner-preferences.ts";
import { Routines } from "../routine/routines.ts";
import { Schedules } from "../schedule/schedules.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import { pageOpenEventPrefix } from "./billy-page-values.ts";
import { BillyPages } from "./billy-pages.ts";
import type { StoredPage } from "./billy-pages.ts";
import { serviceReadOfOpen } from "./open-service-read.ts";
import { pageDrawingOf, shownValueOf } from "./page-drawing-of.ts";
import { pageSourceServicesOf } from "./page-source-services.ts";
import { isResearch } from "./page-source.ts";
import type { FrozenSource } from "./page-source.ts";
import type { PageValue } from "./page-value.ts";
import { readPageSource } from "./read-page-source.ts";
import type { SourceRead } from "./read-page-source.ts";
import { withPicturesOfResearch } from "./research-pictures.ts";
import { pageUpdateStateOf } from "./update-page.ts";

export const lastPageValues = Effect.fnUntraced(function* lastPageValues(
  pageId: string,
  behavior: BehaviorConfig
) {
  const pages = yield* BillyPages;
  const page = yield* pages.byId(pageId);
  if (Option.isNone(page)) {
    return Option.none<LastPageValues>();
  }
  yield* pages.markOpened(pageId);
  const values = yield* pages.lastValuesOf(page.value);
  const update = yield* pageUpdateStateOf(page.value, values);
  return Option.some<LastPageValues>({
    pageId,
    version: page.value.version,
    drawing: pageDrawingOf(
      page.value,
      yield* withPicturesOfResearch(yield* Files, page.value.sources, values),
      yield* ownerTimeZone(behavior)
    ),
    ...(update === undefined ? {} : { update }),
  });
});

const sourceServices = Effect.fnUntraced(function* sourceServices(
  behavior: BehaviorConfig
) {
  const preferences = yield* OwnerPreferences;
  const services = pageSourceServicesOf({
    stores: {
      routines: yield* Routines,
      notes: yield* Notes,
      files: yield* Files,
      journal: yield* Journal,
      schedules: yield* Schedules,
    },
    ownerTimeZone: ownerTimeZone(behavior).pipe(
      Effect.provideService(OwnerPreferences, preferences),
      Effect.orDie
    ),
    scriptRuns: yield* scriptRunSnapshot,
    behavior,
  });
  return { ...services, readService: yield* serviceReadOfOpen(behavior) };
});

interface OpenSource {
  readonly page: StoredPage;
  readonly source: FrozenSource;
}

const shownLastValue = Effect.fnUntraced(function* shownLastValue({
  page,
  source,
}: OpenSource) {
  const pages = yield* BillyPages;
  const [last] = yield* withPicturesOfResearch(
    yield* Files,
    page.sources,
    (yield* pages.lastValuesOf(page)).filter(
      (value) => value.source === source.name
    )
  );
  return shownValueOf(source, last);
});

const shownAfterRead = Effect.fnUntraced(function* shownAfterRead(
  open: OpenSource,
  read: SourceRead
) {
  if (read._tag === "NotRead") {
    return Option.some<CurrentPageSource>({
      source: { ...(yield* shownLastValue(open)), problem: read.problem },
    });
  }
  const pages = yield* BillyPages;
  const { _tag: _read, ...current } = read;
  const value: PageValue = {
    source: open.source.name,
    ...current,
    ownAccounts: [],
  };
  return (yield* pages.keepValue(open.page, value))
    ? Option.some<CurrentPageSource>({
        source: shownValueOf(open.source, value),
      })
    : Option.none<CurrentPageSource>();
});

export const currentPageSource = Effect.fnUntraced(function* currentPageSource(
  { pageId, version, source: name }: CurrentPageSourceRequest,
  behavior: BehaviorConfig
) {
  const pages = yield* BillyPages;
  const page = Option.filter(
    yield* pages.byId(pageId),
    (stored) => stored.version === version
  );
  const source = Option.flatMap(page, ({ sources }) =>
    Option.fromUndefinedOr(sources.find((declared) => declared.name === name))
  );
  if (Option.isNone(page) || Option.isNone(source)) {
    return Option.none<CurrentPageSource>();
  }
  const open = { page: page.value, source: source.value };
  if (isResearch(source.value)) {
    return Option.some<CurrentPageSource>({
      source: yield* shownLastValue(open),
    });
  }
  const read = yield* readPageSource(
    yield* sourceServices(behavior),
    source.value,
    `${pageOpenEventPrefix}${crypto.randomUUID()}`
  );
  return yield* shownAfterRead(open, read);
});
