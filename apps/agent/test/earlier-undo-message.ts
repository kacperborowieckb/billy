import { runInDurableObject } from "cloudflare:test";
import { Effect } from "effect";

import {
  appChannelName,
  appConversationId,
} from "../src/channels/app/mobile-channel.ts";
import type { UndoOffer } from "../src/channels/undo-offer.ts";
import { inPrimaryChannel } from "../src/personal-agent/channel-of-event.ts";
import { ownerChat } from "../src/personal-agent/owner-chat.ts";
import { UndoMessages } from "../src/receipt/undo-messages.ts";
import { fakeChannels } from "./fake-channels.ts";
import { fakeTelegram, fakeTelegramMessageIdAt } from "./fakes.ts";
import { agentOf } from "./forget-test-agent.ts";

export interface EarlierUndoMessage {
  readonly text: string;
  readonly offers: readonly UndoOffer[];
}

export const earlierVersionSent = async (
  ownerId: string,
  { text, offers }: EarlierUndoMessage
) => {
  await runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      Effect.gen(function* earlierVersionSentEffect() {
        const chat = yield* ownerChat;
        if (chat === undefined) {
          return yield* Effect.die(new Error("The Owner has no chat"));
        }
        const { channel, conversationId } = chat;
        const sent = yield* channel.send({
          conversationId,
          text,
          undoOffers: offers,
        });
        if (sent._tag !== "Confirmed" || sent.undoMessages === undefined) {
          return yield* Effect.die(new Error("The message was not sent"));
        }
        return yield* (yield* UndoMessages).record({
          eventId: "earlier-version",
          conversationIdOf: (name) =>
            name === appChannelName ? appConversationId : conversationId,
          messages: sent.undoMessages,
          text,
          offers,
        });
      }).pipe(inPrimaryChannel, Effect.provide(fakeChannels()))
    )
  );
  return fakeTelegramMessageIdAt(fakeTelegram.sent.length - 1);
};
