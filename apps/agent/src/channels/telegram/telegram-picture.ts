import { Effect, Schema } from "effect";

import type { Delivery, OutgoingPicture } from "../channel.ts";
import { failed, send } from "./telegram-send.ts";
import type { TelegramConfig } from "./telegram-send.ts";

const captionLimit = 1024;

const SendPhotoResponseSchema = Schema.Union([
  Schema.Struct({
    ok: Schema.Literal(true),
    result: Schema.Struct({ message_id: Schema.Int }),
  }),
  Schema.Struct({
    ok: Schema.Literal(false),
    description: Schema.optionalKey(Schema.String),
  }),
]);

const photoRequest = (
  config: TelegramConfig,
  { conversationId, mediaType, bytes }: OutgoingPicture,
  caption: string | undefined
) => {
  const form = new FormData();
  form.set("chat_id", conversationId);
  if (caption !== undefined) {
    form.set("caption", caption);
  }
  form.set(
    "photo",
    new Blob([new Uint8Array(bytes)], { type: mediaType }),
    "picture.jpg"
  );
  return new Request(`${config.apiUrl}/bot${config.botToken}/sendPhoto`, {
    method: "POST",
    body: form,
  });
};

const photoDeliveryFrom = (response: Response) =>
  Effect.tryPromise(() => response.json()).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(SendPhotoResponseSchema)),
    Effect.map((answer): Delivery =>
      answer.ok
        ? {
            _tag: "Confirmed",
            channelMessageId: String(answer.result.message_id),
          }
        : failed(
            `Telegram refused the picture (${response.status}): ${answer.description ?? "no description"}`
          )
    ),
    Effect.orElseSucceed(() =>
      failed(`Telegram answered ${response.status} without a result`)
    )
  );

const sendPhoto = (
  config: TelegramConfig,
  picture: OutgoingPicture,
  caption?: string
) =>
  Effect.tryPromise((signal) =>
    (config.fetch ?? fetch)(
      new Request(photoRequest(config, picture, caption), { signal })
    )
  ).pipe(
    Effect.matchEffect({
      onFailure: () => Effect.succeed(failed("Telegram could not be reached")),
      onSuccess: photoDeliveryFrom,
    })
  );

export const sendPicture =
  (config: TelegramConfig) => (picture: OutgoingPicture) =>
    picture.caption.length <= captionLimit
      ? sendPhoto(config, picture, picture.caption)
      : sendPhoto(config, picture).pipe(
          Effect.andThen(
            send(config)({
              conversationId: picture.conversationId,
              text: picture.caption,
            })
          )
        );
