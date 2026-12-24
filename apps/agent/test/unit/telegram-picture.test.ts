import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { sendPicture } from "../../src/channels/telegram/telegram-picture.ts";

const longCaption = "a".repeat(1025);

const sendsWith = async (textIsAccepted: boolean) => {
  const methods: string[] = [];
  const delivery = await Effect.runPromise(
    sendPicture({
      apiUrl: "https://telegram.test",
      botToken: "token",
      edgeUrl: "",
      fetch: (input) => {
        const method = new Request(input).url.split("/").at(-1) ?? "";
        methods.push(method);
        return Promise.resolve(
          textIsAccepted || method !== "sendMessage"
            ? Response.json({ ok: true, result: { message_id: 7 } })
            : Response.json(
                { ok: false, description: "Bad Request" },
                { status: 400 }
              )
        );
      },
    })({
      conversationId: "1",
      fileId: "file",
      name: "picture",
      caption: longCaption,
      mediaType: "image/jpeg",
      bytes: Uint8Array.of(1),
    })
  );
  return { methods, tag: delivery._tag };
};

describe(sendPicture, () => {
  it("sends a long caption before the picture, and no picture without it", async () => {
    expect(await sendsWith(true)).toEqual({
      methods: ["sendMessage", "sendPhoto"],
      tag: "Confirmed",
    });
    const refused = await sendsWith(false);
    expect(refused.methods).not.toContain("sendPhoto");
    expect(refused.tag).not.toBe("Confirmed");
  });
});
