import { Schema } from "effect";

const screenshotQuality = 60;

const ScreenshotSchema = Schema.Struct({
  data: Schema.Uint8ArrayFromBase64,
});

type SendCommand = (
  method: string,
  params: Record<string, unknown>
) => Promise<unknown>;

export const pageScreenshotOf = async (send: SendCommand) => {
  const answer = await send("Page.captureScreenshot", {
    format: "jpeg",
    quality: screenshotQuality,
  });
  return Schema.decodeUnknownSync(ScreenshotSchema)(answer).data;
};
