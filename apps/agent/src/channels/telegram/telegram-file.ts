import { Data, Effect, Schema } from "effect";

import { isTooLargeToTake } from "../../file/file-limits.ts";
import type { ReceivedFile } from "../../file/received-file.ts";
import type { TelegramAttachment } from "./update.ts";

export interface TelegramFileAccess {
  readonly apiUrl: string;
  readonly botToken: string;
}

const FilePathSchema = Schema.Struct({
  ok: Schema.Literal(true),
  result: Schema.Struct({ file_path: Schema.String }),
});

const decodeFilePath = Schema.decodeUnknownEffect(FilePathSchema);

const notDownloaded: ReceivedFile = {
  _tag: "Refused",
  reason: "not_downloaded",
};

const tooLarge: ReceivedFile = {
  _tag: "Refused",
  reason: "too_large_to_take",
};

export class TelegramFileUnavailable extends Data.TaggedError(
  "TelegramFileUnavailable"
)<{ readonly status: number }> {}

const isTransient = (status: number) => status === 429 || status >= 500;

const answered = (url: string) =>
  Effect.tryPromise(() => fetch(url)).pipe(
    Effect.filterOrFail(
      ({ status }) => !isTransient(status),
      ({ status }) => new TelegramFileUnavailable({ status })
    )
  );

export const downloadedTelegramFile = Effect.fnUntraced(
  function* downloadedTelegramFile(
    { apiUrl, botToken }: TelegramFileAccess,
    { telegramFileId, byteSize, ...attachment }: TelegramAttachment
  ) {
    if (byteSize !== undefined && isTooLargeToTake(byteSize)) {
      return tooLarge;
    }
    const lookup = yield* answered(
      `${apiUrl}/bot${botToken}/getFile?file_id=${encodeURIComponent(telegramFileId)}`
    );
    if (!lookup.ok) {
      return notDownloaded;
    }
    const { result } = yield* Effect.tryPromise(() => lookup.json()).pipe(
      Effect.flatMap(decodeFilePath)
    );
    const download = yield* answered(
      `${apiUrl}/file/bot${botToken}/${result.file_path}`
    );
    if (!download.ok) {
      return notDownloaded;
    }
    const buffer = yield* Effect.tryPromise(() => download.arrayBuffer());
    return isTooLargeToTake(buffer.byteLength)
      ? tooLarge
      : ({
          ...attachment,
          _tag: "Bytes",
          bytes: new Uint8Array(buffer),
        } satisfies ReceivedFile);
  }
);
