import type { BrowserVisitor } from "./browser-engine.ts";
import { browserWindow } from "./page-input.ts";

type SendToPage = (
  method: string,
  params: Record<string, unknown>
) => Promise<unknown>;

export const presentVisitor = async (
  send: SendToPage,
  { locale, timeZone }: BrowserVisitor
) => {
  await send("Emulation.setLocaleOverride", { locale });
  await send("Emulation.setTimezoneOverride", { timezoneId: timeZone });
  await send("Network.setExtraHTTPHeaders", {
    headers: { "Accept-Language": locale },
  });
  await send("Emulation.setDeviceMetricsOverride", {
    ...browserWindow,
    deviceScaleFactor: 1,
    mobile: false,
  });
};
