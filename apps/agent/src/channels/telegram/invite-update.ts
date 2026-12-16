import { Option, Schema } from "effect";

import { inviteCodeOfJoinPress, inviteCodeOfStart } from "./invite-link.ts";
import { TelegramUpdateSchema, textMessageFrom } from "./update.ts";

interface InviteUpdateFields {
  readonly senderId: number;
  readonly conversationId: string;
  readonly code: string;
}

export interface InviteOpened extends InviteUpdateFields {
  readonly _tag: "Opened";
}

export interface InviteJoinPressed extends InviteUpdateFields {
  readonly _tag: "JoinPressed";
  readonly pressId: string;
  readonly channelMessageId: string;
}

export type InviteUpdate = InviteOpened | InviteJoinPressed;

const inviteOpenedFrom = (body: unknown): Option.Option<InviteUpdate> =>
  textMessageFrom(body).pipe(
    Option.flatMap(({ senderId, message }) =>
      Option.fromUndefinedOr(inviteCodeOfStart(message.text)).pipe(
        Option.map((code) => ({
          _tag: "Opened",
          senderId,
          conversationId: message.conversationId,
          code,
        }))
      )
    )
  );

const inviteJoinPressedFrom = (body: unknown): Option.Option<InviteUpdate> =>
  Schema.decodeUnknownOption(TelegramUpdateSchema)(body).pipe(
    Option.flatMap(({ callback_query: press }) => {
      const code =
        press?.data === undefined
          ? undefined
          : inviteCodeOfJoinPress(press.data);
      if (
        press?.message === undefined ||
        code === undefined ||
        press.from.is_bot ||
        press.message.chat.type !== "private"
      ) {
        return Option.none();
      }
      return Option.some({
        _tag: "JoinPressed",
        senderId: press.from.id,
        pressId: press.id,
        conversationId: String(press.message.chat.id),
        channelMessageId: String(press.message.message_id),
        code,
      });
    })
  );

export const inviteUpdateFrom = (body: unknown) =>
  inviteOpenedFrom(body).pipe(Option.orElse(() => inviteJoinPressedFrom(body)));
