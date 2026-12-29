import type { PageAppearance } from "../page-drawing.ts";

interface TelegramBridge {
  readonly postEvent: (event: string, data: string) => void;
}

declare global {
  interface Window {
    TelegramWebviewProxy?: TelegramBridge;
  }
}

const telegramWebOrigin = "https://web.telegram.org";

const launchFields = new URLSearchParams(window.location.hash.slice(1));

export const loginData = launchFields.get("tgWebAppData") ?? "";

export const tellTelegram = (
  event: string,
  data: Readonly<Record<string, boolean | string>> = {}
) => {
  if (window.TelegramWebviewProxy !== undefined) {
    window.TelegramWebviewProxy.postEvent(event, JSON.stringify(data));
    return;
  }
  if (window.parent !== window) {
    window.parent.postMessage(
      JSON.stringify({ eventType: event, eventData: data }),
      telegramWebOrigin
    );
  }
};

const colorPattern =
  /^#(?<red>[0-9a-f]{2})(?<green>[0-9a-f]{2})(?<blue>[0-9a-f]{2})$/iu;

const middleBrightness = 128;

const isDark = (color: string) => {
  const {
    red = "",
    green = "",
    blue = "",
  } = colorPattern.exec(color)?.groups ?? {};
  const brightness =
    0.299 * Number.parseInt(red, 16) +
    0.587 * Number.parseInt(green, 16) +
    0.114 * Number.parseInt(blue, 16);
  return Number.isNaN(brightness) ? undefined : brightness < middleBrightness;
};

const backgroundColor = () => {
  try {
    const colors: unknown = JSON.parse(
      launchFields.get("tgWebAppThemeParams") ?? "{}"
    );
    return typeof colors === "object" &&
      colors !== null &&
      "bg_color" in colors &&
      typeof colors.bg_color === "string"
      ? colors.bg_color
      : "";
  } catch {
    return "";
  }
};

export const appearanceInTelegram = (): PageAppearance => {
  const dark = isDark(backgroundColor());
  return dark === undefined ? {} : { theme: dark ? "dark" : "light" };
};
