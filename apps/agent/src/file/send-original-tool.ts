import { Effect, Option, Schema } from "effect";

import type { Delivery, OutgoingFile } from "../channels/channel.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import {
  recordedTool,
  unconfirmedToolMessage,
} from "../personal-agent/recorded-tool.ts";
import type { RecordedToolServices } from "../personal-agent/recorded-tool.ts";
import { originalFilenameOf } from "./file-name.ts";
import { filesToolName } from "./file-tool-names.ts";
import { fileIdField, fileOpField } from "./files-input-fields.ts";
import { jobTextMediaType } from "./files.ts";
import type { Files } from "./files.ts";
import { unknownFileMessage } from "./read-file-tool.ts";

export type SendFileToOwner = (
  file: Omit<OutgoingFile, "conversationId">
) => Effect.Effect<Delivery>;

export interface SendOriginalServices extends Omit<
  RecordedToolServices,
  "eventId"
> {
  readonly files: Pick<Files["Service"], "byId" | "bytesOf">;
  readonly sendFileToOwner: SendFileToOwner;
}

export const originalNotSentMessage =
  "The File was not sent. Do not try it again in this reply. Tell the Owner that you could not send it.";

export const noOriginalMessage =
  "This File has no original to send, so nothing was sent. Tell the Owner that you could not send it because only its text is kept.";

export const originalMissingMessage =
  "The original of this File is missing, so nothing was sent. Tell the Owner that you could not send it because the original is gone.";

const SendOriginalInput = Schema.Struct({
  op: fileOpField("send_original"),
  fileId: fileIdField,
});

const notSent = new ToolFailed({ message: originalNotSentMessage });

const mayBeSent = new ToolFailed({
  message: unconfirmedToolMessage,
  unconfirmed: true,
});

const originalOf = Effect.fnUntraced(
  function* originalOf(files: SendOriginalServices["files"], fileId: string) {
    const stored = yield* files.byId(fileId);
    if (Option.isNone(stored)) {
      return yield* new ToolFailed({ message: unknownFileMessage });
    }
    const { version, mediaType } = stored.value;
    if (mediaType === jobTextMediaType) {
      return yield* new ToolFailed({ message: noOriginalMessage });
    }
    const bytes = yield* files.bytesOf(fileId, version);
    if (Option.isNone(bytes)) {
      return yield* new ToolFailed({ message: originalMissingMessage });
    }
    return {
      fileId,
      filename: originalFilenameOf(stored.value),
      mediaType,
      bytes: bytes.value,
    };
  },
  Effect.catchIf(
    (failure) => !(failure instanceof ToolFailed),
    (failure) =>
      Effect.logError("The original of a File was not read", failure).pipe(
        Effect.andThen(Effect.fail(notSent))
      )
  )
);

export const sendOriginalTool = (
  { files, sendFileToOwner, progress, redactor }: SendOriginalServices,
  eventId: string
) =>
  recordedTool(
    { eventId, progress, redactor },
    {
      name: filesToolName,
      description:
        "{fileId}: sends the original of one File to the Owner in this chat, as a document. Call it when the Owner asks to get a File back. When several Files fit, send none of them, and ask which one with the kind, day, and caption of each. Say that you sent it only after this call gave sent.",
      inputSchema: SendOriginalInput,
      callClass: "Read",
      hasExternalEffect: true as const,
      failureMessage: originalNotSentMessage,
      work: ({ fileId }) =>
        Effect.gen(function* sendOriginalWork() {
          const original = yield* originalOf(files, fileId);
          const delivery = yield* sendFileToOwner(original);
          if (delivery._tag === "Failed") {
            yield* Effect.logWarning("The original of a File was not sent", {
              reason: delivery.reason,
            });
            return yield* delivery.mayBeInChat === true ? mayBeSent : notSent;
          }
          return { sent: true, name: original.filename };
        }),
    }
  );
