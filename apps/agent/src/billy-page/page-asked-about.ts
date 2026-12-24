import { pageIdOfReplyTarget } from "@repo/contracts/billy-page";
import type { AskAboutPageAnswer } from "@repo/contracts/billy-page";
import { Effect, Option } from "effect";

import { telegramChannelName } from "../channels/telegram/telegram-channel.ts";
import { DisplayTranscript } from "../display-transcript/display-transcript.ts";
import type { Burst } from "../personal-agent/burst.ts";
import { turnEventOf } from "../personal-agent/burst.ts";
import { inChannel } from "../personal-agent/channel-of-event.ts";
import { ownerChat } from "../personal-agent/owner-chat.ts";
import { repliedToIdsOf } from "../personal-agent/undo-items-section.ts";
import { billyPagesToolName } from "./billy-page-values.ts";
import { BillyPages } from "./billy-pages.ts";
import type { StoredPage } from "./billy-pages.ts";

export const askAboutPageText = (name: string) =>
  `About "${name}": what do you want to know or change?`;

const shownPageOf = ({ name, pageId, trustLevel }: StoredPage) =>
  trustLevel === "untrusted"
    ? `pageId ${pageId}`
    : `${JSON.stringify(name)} (pageId ${pageId})`;

const readFirst = `Call ${billyPagesToolName} with op read before you answer about it or change it.`;

const storedPagesOf = Effect.fnUntraced(function* storedPagesOf(
  pageIds: readonly string[]
) {
  const pages = yield* BillyPages;
  return (yield* Effect.forEach([...new Set(pageIds)], pages.byId)).flatMap(
    Option.toArray
  );
});

export const askedPageSection = Effect.fnUntraced(function* askedPageSection(
  burst: Burst
) {
  const { channel } = turnEventOf(burst);
  const transcript = yield* DisplayTranscript;
  const repliedToIds = repliedToIdsOf(burst);
  const named = yield* storedPagesOf([
    ...repliedToIds.flatMap((id) => pageIdOfReplyTarget(id) ?? []),
    ...(yield* transcript.pagesOfMessages(channel, repliedToIds)),
  ]);
  if (named.length > 0) {
    return [
      `The Owner writes about this page of theirs: ${named.map(shownPageOf).join(", ")}. ${readFirst}`,
    ];
  }
  if (repliedToIds.length > 0) {
    return [];
  }
  const last = yield* storedPagesOf(
    Option.toArray(yield* transcript.pageOfLastBillyMessage(channel))
  );
  return last.map(
    (page) =>
      `Your last message in this chat was about this page of the Owner: ${shownPageOf(page)}. When the Owner writes about it, for example "remove the second one", they mean this page. ${readFirst}`
  );
});

export const askAboutPage = Effect.fnUntraced(function* askAboutPage(
  pageId: string
) {
  const page = yield* (yield* BillyPages).byId(pageId);
  if (Option.isNone(page)) {
    return Option.none<AskAboutPageAnswer>();
  }
  const chat = yield* ownerChat;
  if (chat === undefined) {
    return Option.some<AskAboutPageAnswer>({ asked: false });
  }
  const delivery = yield* chat.channel.send({
    conversationId: chat.conversationId,
    text: askAboutPageText(page.value.name),
    asksAboutPageId: pageId,
  });
  if (delivery._tag === "Failed") {
    yield* Effect.logWarning("The question about a page was not sent", {
      reason: delivery.reason,
    });
  }
  return Option.some<AskAboutPageAnswer>({
    asked: delivery._tag === "Confirmed",
  });
}, inChannel(telegramChannelName));
