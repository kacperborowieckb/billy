import { BrowserFailed } from "./browser-failed.ts";
import type { PagePicture } from "./browser-look.ts";

interface PictureSource {
  readonly page: () => Promise<{ readonly id: number; readonly url: string }>;
  readonly screenshot: () => Promise<PagePicture["screenshot"]>;
}

const pictureOfOnePage = async ({
  page,
  screenshot,
}: PictureSource): Promise<PagePicture | undefined> => {
  const before = await page();
  const taken = await screenshot();
  const { id, url } = await page();
  return id === before.id && url === before.url
    ? { url, screenshot: taken }
    : undefined;
};

export const steadyPictureOf = async (
  source: PictureSource
): Promise<PagePicture> => {
  const picture =
    (await pictureOfOnePage(source)) ?? (await pictureOfOnePage(source));
  if (picture === undefined) {
    throw new BrowserFailed({
      reason: "command_refused",
      detail: "the page changed while the picture was taken",
    });
  }
  return picture;
};
