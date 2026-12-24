import { writeFileSync } from "node:fs";
import nodePath from "node:path";

import {
  CurrentPageSourceSchema,
  currentPageSourcePath,
  LastPageValuesSchema,
  lastPageValuesPath,
  listPagesPath,
  PageListSchema,
} from "@repo/contracts/billy-page";
import type { LastPageValues } from "@repo/contracts/billy-page";
import { deviceAuthorizationOf } from "@repo/contracts/device-socket";
import { revokeDevicePath } from "@repo/contracts/devices";
import type { PairedDevice } from "@repo/contracts/pairing";
import type { TranscriptItem } from "@repo/contracts/transcript";
import { Effect, Schedule } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";

import { wordsAboutPageLines } from "./ask-about-page.ts";
import type { SayAboutPage } from "./ask-about-page.ts";
import { itemLine } from "./device-approval.ts";
import { isPage } from "./device-socket-client.ts";
import type { DeviceSocket } from "./device-socket-client.ts";
import { FrameMissing } from "./frame-missing.ts";
import { pageInChrome, updateLines, valueLine } from "./open-page.ts";
import {
  askedWith,
  callerFolderOf,
  decodedAs,
  OpenPageFailed,
} from "./page-ask.ts";
import { shareLines } from "./share-page.ts";

interface PageCard {
  readonly item: TranscriptItem;
  readonly pageId: string;
}

const pageCardOf = (item: TranscriptItem): readonly PageCard[] =>
  "pageId" in item && item.pageId !== undefined
    ? [{ item, pageId: item.pageId }]
    : [];

const cardWait = { schedule: Schedule.spaced("250 millis"), times: 40 };

const pageCardNow = Effect.fnUntraced(function* pageCardNow(
  socket: DeviceSocket
) {
  const after = socket.frames.length;
  socket.send({ _tag: "ReadNewest" });
  const page = yield* socket.frameAfter(after, "Page", isPage);
  const card = page.items.flatMap(pageCardOf).at(-1);
  return card ?? (yield* new FrameMissing({ wanted: "a page card" }));
});

export const newestPageCard = (socket: DeviceSocket) =>
  pageCardNow(socket).pipe(Effect.retry(cardWait));

interface DevicePageOptions {
  readonly workerUrl: URL;
  readonly device: PairedDevice;
  readonly card: PageCard;
  readonly modelCallCount: () => number | null;
  readonly out: string | undefined;
  readonly share: boolean;
  readonly wordsAboutPage: {
    readonly texts: readonly string[];
    readonly say: SayAboutPage;
  };
}

const listedBy = Effect.fnUntraced(function* listedBy(
  workerUrl: URL,
  authorization: string
) {
  const client = yield* HttpClient.HttpClient;
  const response = yield* client.execute(
    HttpClientRequest.get(new URL(listPagesPath, workerUrl)).pipe(
      HttpClientRequest.setHeader("Authorization", authorization)
    )
  );
  return { status: response.status, body: yield* response.text };
});

const drawnLines = Effect.fnUntraced(function* drawnLines(
  { layout, ...drawing }: LastPageValues["drawing"],
  out: string | undefined
) {
  if (out === undefined) {
    return [];
  }
  const folder = callerFolderOf(out);
  writeFileSync(nodePath.join(folder, "layout.html"), layout);
  writeFileSync(
    nodePath.join(folder, "drawing.json"),
    JSON.stringify(drawing, null, 2)
  );
  return [yield* pageInChrome(folder, folder, "app")];
});

export const openPageOfDeviceLines = Effect.fnUntraced(
  function* openPageOfDeviceLines({
    workerUrl,
    device,
    card: { item, pageId },
    modelCallCount,
    out,
    share,
    wordsAboutPage,
  }: DevicePageOptions) {
    const authorization = deviceAuthorizationOf(device);
    const ask = askedWith(workerUrl, authorization);
    const modelCallsBefore = modelCallCount();
    const { pages } = yield* listedBy(workerUrl, authorization).pipe(
      Effect.flatMap(decodedAs(listPagesPath, PageListSchema))
    );
    const last = yield* ask(lastPageValuesPath, { pageId }).pipe(
      Effect.flatMap(decodedAs(lastPageValuesPath, LastPageValuesSchema))
    );
    const names = Object.entries(last.drawing.sources);
    const current = yield* Effect.forEach(names, ([name]) =>
      ask(currentPageSourcePath, {
        pageId,
        version: last.version,
        source: name,
      }).pipe(
        Effect.flatMap(
          decodedAs(currentPageSourcePath, CurrentPageSourceSchema)
        ),
        Effect.map(({ source }) => [name, source] as const)
      )
    );
    const modelCallsAfter = modelCallCount();
    const drawing = {
      ...last.drawing,
      sources: Object.fromEntries(current),
    };
    const drawn = yield* drawnLines(drawing, out);
    const shared = share
      ? yield* shareLines({
          ask,
          shown: { ...last, drawing },
          documentsInChat: () => [],
          out,
        })
      : [];
    const updated = yield* updateLines(ask, last);
    const said = yield* wordsAboutPageLines(ask, pageId, wordsAboutPage);
    const revoked = yield* ask(revokeDevicePath, {
      deviceId: device.deviceId,
    });
    const refusals = {
      [`GET ${listPagesPath}`]: yield* listedBy(workerUrl, authorization),
      [`POST ${lastPageValuesPath}`]: yield* ask(lastPageValuesPath, {
        pageId,
      }),
    };
    const opened = Object.entries(refusals).find(
      ([, { status }]) => status !== 401
    );
    if (opened !== undefined) {
      return yield* new OpenPageFailed({
        step: `${opened[0]} after the revoke`,
        detail: `expected 401, got ${opened[1].status}`,
      });
    }
    return [
      `App page card:${itemLine(item).slice(1)}`,
      ...pages.map(
        (page) =>
          `Pages screen: "${page.name}" (${page.pageId}), last used at ${page.lastUsedAt}`
      ),
      ...names.map(([name, source]) => valueLine("Last", name, source)),
      ...current.map(([name, source]) => valueLine("Current", name, source)),
      ...(modelCallsBefore === null || modelCallsAfter === null
        ? []
        : [
            `Model calls that the open made: ${modelCallsAfter - modelCallsBefore}`,
          ]),
      ...shared,
      ...drawn,
      ...updated,
      ...said,
      `Revoked this Device: ${revoked.status}`,
      ...Object.entries(refusals).map(
        ([route, { status, body }]) =>
          `${route} after the revoke: ${status} ${body}`
      ),
    ];
  },
  Effect.provide(FetchHttpClient.layer)
);
