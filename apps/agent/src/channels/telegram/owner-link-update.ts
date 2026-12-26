import { Option, Schema } from "effect";

import { ownerLinkOfPress, ownerLinkOfStart } from "./owner-link.ts";
import type { OwnerLink } from "./owner-link.ts";
import { TelegramUpdateSchema, textMessageFrom } from "./update.ts";

interface OwnerLinkUpdateFields {
  readonly senderId: number;
  readonly conversationId: string;
  readonly link: OwnerLink;
}

export interface OwnerLinkOpened extends OwnerLinkUpdateFields {
  readonly _tag: "Opened";
}

export interface OwnerLinkPressed extends OwnerLinkUpdateFields {
  readonly _tag: "Pressed";
  readonly pressId: string;
  readonly channelMessageId: string;
}

export type OwnerLinkUpdate = OwnerLinkOpened | OwnerLinkPressed;

const linkOpenedFrom = (body: unknown): Option.Option<OwnerLinkUpdate> =>
  textMessageFrom(body).pipe(
    Option.flatMap(({ senderId, message }) =>
      Option.fromUndefinedOr(ownerLinkOfStart(message.text)).pipe(
        Option.map((link) => ({
          _tag: "Opened",
          senderId,
          conversationId: message.conversationId,
          link,
        }))
      )
    )
  );

const linkPressedFrom = (body: unknown): Option.Option<OwnerLinkUpdate> =>
  Schema.decodeUnknownOption(TelegramUpdateSchema)(body).pipe(
    Option.flatMap(({ callback_query: press }) => {
      const link =
        press?.data === undefined ? undefined : ownerLinkOfPress(press.data);
      if (
        press?.message === undefined ||
        link === undefined ||
        press.from.is_bot ||
        press.message.chat.type !== "private"
      ) {
        return Option.none();
      }
      return Option.some({
        _tag: "Pressed",
        senderId: press.from.id,
        pressId: press.id,
        conversationId: String(press.message.chat.id),
        channelMessageId: String(press.message.message_id),
        link,
      });
    })
  );

export const ownerLinkUpdateFrom = (body: unknown) =>
  linkOpenedFrom(body).pipe(Option.orElse(() => linkPressedFrom(body)));
