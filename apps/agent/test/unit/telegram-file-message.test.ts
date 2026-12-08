import { describe, expect, it } from "vitest";

import {
  fileMessageFrom,
  textMessageFrom,
} from "../../src/channels/telegram/update.ts";

const updateWith = (fields: object) => ({
  update_id: 1,
  message: {
    message_id: 2,
    date: 1_794_000_000,
    chat: { id: 3, type: "private" },
    from: { id: 3, is_bot: false },
    ...fields,
  },
});

const recording = { file_id: "f", duration: 5, file_size: 10 };

describe("a Telegram recording update", () => {
  it.each([
    { field: "voice", ownerRecorded: true, mediaType: "audio/ogg" },
    { field: "audio", ownerRecorded: false, mediaType: "audio/mpeg" },
  ])("reads $field with its caption", ({ field, ownerRecorded, mediaType }) => {
    const update = updateWith({ [field]: recording, caption: "listen" });

    const parsed = fileMessageFrom(update);

    expect(parsed).toMatchObject({
      value: {
        message: { text: "listen", channelUpdateId: "1" },
        attachment: {
          telegramFileId: "f",
          durationSeconds: 5,
          byteSize: 10,
          ownerRecorded,
          mediaType,
        },
      },
    });
    expect(textMessageFrom(update)._tag).toBe("None");
  });

  it("takes an empty text when there is no caption", () => {
    expect(fileMessageFrom(updateWith({ voice: recording }))).toMatchObject({
      value: { message: { text: "" } },
    });
  });

  it("is not a File message for plain text", () => {
    expect(fileMessageFrom(updateWith({ text: "hi" }))._tag).toBe("None");
  });
});
