import type {
  SharePageAnswer,
  SharePageRequest,
} from "@repo/contracts/billy-page";
import { Effect, Option } from "effect";

import { base64OfBytes } from "../base64.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { ChannelName } from "../channels/channel-name.ts";
import { telegramChannelName } from "../channels/telegram/telegram-channel.ts";
import { Files } from "../file/files.ts";
import type { StoredFile } from "../file/files.ts";
import {
  scriptRunSnapshot,
  toolCostRecorder,
} from "../personal-agent/agent-tool-services.ts";
import { inChannel } from "../personal-agent/channel-of-event.ts";
import { ownerChat } from "../personal-agent/owner-chat.ts";
import { OwnerPreferences } from "../preferences/owner-preferences.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import { BillyPages } from "./billy-pages.ts";
import type { StoredPage } from "./billy-pages.ts";
import { copyPage } from "./copy-page.ts";
import type { CopyPageServices } from "./copy-page.ts";
import { PagePictures } from "./page-pictures.ts";
import type { PageValue } from "./page-value.ts";

export const newerValuesText =
  "The page has newer values now. Open it again, and then share it.";

export const copyNotSentText =
  "I could not send the copy to the chat. Try again.";

const shareEventPrefix = "page-share:";

const notCopied = (reason: string): SharePageAnswer => ({
  _tag: "NotCopied",
  reason,
});

const showedTheValues = (
  { sources }: StoredPage,
  values: readonly PageValue[],
  shown: SharePageRequest["shown"]
) =>
  sources.every(
    ({ name }) =>
      (values.find(({ source }) => source === name)?.readAt ?? "") ===
      (shown[name]?.readAt ?? "")
  );

const problemsOf = (shown: SharePageRequest["shown"]) =>
  Object.fromEntries(
    Object.entries(shown).flatMap(([name, { problem }]) =>
      problem === undefined ? [] : [[name, problem] as const]
    )
  );

const copyServices = Effect.fnUntraced(function* copyServices(
  behavior: BehaviorConfig
) {
  const preferences = yield* OwnerPreferences;
  const { reachedCostLimitOf } = yield* scriptRunSnapshot;
  return {
    pages: yield* BillyPages,
    files: yield* Files,
    pictures: yield* PagePictures,
    ownerTimeZone: ownerTimeZone(behavior).pipe(
      Effect.provideService(OwnerPreferences, preferences),
      Effect.orDie
    ),
    reachedCostLimit: reachedCostLimitOf(behavior),
    recordToolCost: yield* toolCostRecorder,
    behavior,
  } satisfies CopyPageServices;
});

const sentToChat = Effect.fnUntraced(function* sentToChat(
  { fileId, name, mediaType }: StoredFile,
  bytes: Uint8Array
) {
  const chat = yield* ownerChat;
  if (chat === undefined) {
    return notCopied(copyNotSentText);
  }
  const delivery = yield* chat.channel.sendFile({
    conversationId: chat.conversationId,
    fileId,
    filename: name,
    mediaType,
    bytes,
  });
  if (delivery._tag === "Failed") {
    yield* Effect.logWarning("The copy of a page was not sent", {
      reason: delivery.reason,
    });
    return notCopied(copyNotSentText);
  }
  return { _tag: "SentToChat" } satisfies SharePageAnswer;
});

export const sharePage = Effect.fnUntraced(function* sharePage(
  { pageId, version, form, shown }: SharePageRequest,
  shownIn: ChannelName,
  behavior: BehaviorConfig
) {
  const pages = yield* BillyPages;
  const page = Option.filter(
    yield* pages.byId(pageId),
    (stored) => stored.version === version
  );
  if (Option.isNone(page)) {
    return Option.none<SharePageAnswer>();
  }
  const values = yield* pages.lastValuesOf(page.value);
  if (!showedTheValues(page.value, values, shown)) {
    return Option.some(notCopied(newerValuesText));
  }
  const answer = yield* copyPage(yield* copyServices(behavior), {
    page: page.value,
    values,
    problems: problemsOf(shown),
    form,
    eventId: `${shareEventPrefix}${crypto.randomUUID()}`,
  }).pipe(
    Effect.flatMap(({ file, bytes }) =>
      shownIn === telegramChannelName
        ? sentToChat(file, bytes).pipe(inChannel(telegramChannelName))
        : Effect.succeed<SharePageAnswer>({
            _tag: "Copied",
            filename: file.name,
            base64: base64OfBytes(bytes),
          })
    ),
    Effect.catchTag("PageNotCopied", ({ ownerText }) =>
      Effect.succeed(notCopied(ownerText))
    )
  );
  return Option.some(answer);
});
