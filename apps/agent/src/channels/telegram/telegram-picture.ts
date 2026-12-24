import { Effect, Schema } from "effect";

import type { Delivery, OutgoingAlbum, OutgoingPicture } from "../channel.ts";
import type { InlineKeyboard } from "./approval-keyboard.ts";
import { failed, send } from "./telegram-send.ts";
import type { TelegramConfig } from "./telegram-send.ts";

const captionLimit = 1024;

const SentMessageSchema = Schema.Struct({ message_id: Schema.Int });

const RefusalSchema = Schema.Struct({
  ok: Schema.Literal(false),
  description: Schema.optionalKey(Schema.String),
});

const SendPhotoResponseSchema = Schema.Union([
  Schema.Struct({ ok: Schema.Literal(true), result: SentMessageSchema }),
  RefusalSchema,
]);

const SendMediaGroupResponseSchema = Schema.Union([
  Schema.Struct({
    ok: Schema.Literal(true),
    result: Schema.NonEmptyArray(SentMessageSchema),
  }),
  RefusalSchema,
]);

const fitsCaption = ({ caption }: OutgoingPicture) =>
  caption.length <= captionLimit;

const pictureBlob = ({ mediaType, bytes }: OutgoingPicture) =>
  new Blob([new Uint8Array(bytes)], { type: mediaType });

const requestOf = (config: TelegramConfig, method: string, form: FormData) =>
  new Request(`${config.apiUrl}/bot${config.botToken}/${method}`, {
    method: "POST",
    body: form,
  });

const photoRequest = (
  config: TelegramConfig,
  picture: OutgoingPicture,
  keyboard?: InlineKeyboard
) => {
  const form = new FormData();
  form.set("chat_id", picture.conversationId);
  if (fitsCaption(picture)) {
    form.set("caption", picture.caption);
  }
  form.set("photo", pictureBlob(picture), "picture.jpg");
  if (keyboard !== undefined) {
    form.set("reply_markup", JSON.stringify({ inline_keyboard: keyboard }));
  }
  return requestOf(config, "sendPhoto", form);
};

const mediaGroupRequest = (config: TelegramConfig, album: OutgoingAlbum) => {
  const form = new FormData();
  form.set("chat_id", album[0].conversationId);
  form.set(
    "media",
    JSON.stringify(
      album.map((picture, index) => ({
        type: "photo",
        media: `attach://picture${index}`,
        ...(fitsCaption(picture) ? { caption: picture.caption } : {}),
      }))
    )
  );
  for (const [index, picture] of album.entries()) {
    form.set(`picture${index}`, pictureBlob(picture), `picture${index}.jpg`);
  }
  return requestOf(config, "sendMediaGroup", form);
};

const refusedOf = (
  response: Response,
  { description = "no description" }: typeof RefusalSchema.Type
) =>
  failed(`Telegram refused the picture (${response.status}): ${description}`);

const deliveryFrom =
  <Answer>(
    schema: Schema.Codec<Answer, unknown>,
    deliveryOf: (answer: Answer, response: Response) => Delivery
  ) =>
  (response: Response) =>
    Effect.tryPromise(() => response.json()).pipe(
      Effect.flatMap(Schema.decodeUnknownEffect(schema)),
      Effect.map((answer) => deliveryOf(answer, response)),
      Effect.orElseSucceed(() =>
        failed(`Telegram answered ${response.status} without a result`)
      )
    );

const photoDeliveryFrom = deliveryFrom(
  SendPhotoResponseSchema,
  (answer, response): Delivery =>
    answer.ok
      ? {
          _tag: "Confirmed",
          channelMessageId: String(answer.result.message_id),
        }
      : refusedOf(response, answer)
);

const albumDeliveryFrom = deliveryFrom(
  SendMediaGroupResponseSchema,
  (answer, response): Delivery => {
    if (!answer.ok) {
      return refusedOf(response, answer);
    }
    const messageIds = answer.result.map(({ message_id }) =>
      String(message_id)
    );
    return {
      _tag: "Confirmed",
      channelMessageId: messageIds.at(-1) ?? "",
      earlierChannelMessageIds: messageIds.slice(0, -1),
    };
  }
);

const sentTo = (
  config: TelegramConfig,
  request: () => Request,
  deliveryOf: (response: Response) => Effect.Effect<Delivery>
) =>
  Effect.tryPromise((signal) =>
    (config.fetch ?? fetch)(new Request(request(), { signal }))
  ).pipe(
    Effect.matchEffect({
      onFailure: () => Effect.succeed(failed("Telegram could not be reached")),
      onSuccess: deliveryOf,
    })
  );

const sendLongCaptions = (
  config: TelegramConfig,
  pictures: readonly OutgoingPicture[]
) =>
  Effect.forEach(
    pictures.filter((picture) => !fitsCaption(picture)),
    ({ conversationId, caption }) =>
      send(config)({ conversationId, text: caption })
  ).pipe(Effect.map((sent) => sent.find(({ _tag }) => _tag !== "Confirmed")));

const afterLongCaptions = (
  config: TelegramConfig,
  pictures: readonly OutgoingPicture[],
  sent: Effect.Effect<Delivery>
) =>
  sendLongCaptions(config, pictures).pipe(
    Effect.flatMap((notSent) =>
      notSent === undefined ? sent : Effect.succeed(notSent)
    )
  );

export const sendPicture =
  (config: TelegramConfig, keyboard?: InlineKeyboard) =>
  (picture: OutgoingPicture) =>
    afterLongCaptions(
      config,
      [picture],
      sentTo(
        config,
        () => photoRequest(config, picture, keyboard),
        photoDeliveryFrom
      )
    );

export const sendAlbum = (config: TelegramConfig) => (album: OutgoingAlbum) =>
  afterLongCaptions(
    config,
    album,
    sentTo(config, () => mediaGroupRequest(config, album), albumDeliveryFrom)
  );
