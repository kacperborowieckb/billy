import { telegramScript } from "./generated/telegram.ts";
import { escapeMarkup } from "./markup.ts";
import { telegramPolicy } from "./telegram-policy.ts";

export interface TelegramPageRoutes {
  readonly lastValuesPath: string;
  readonly currentSourcePath: string;
}

export { telegramPolicy } from "./telegram-policy.ts";

const style =
  ":root{color-scheme:light dark}html,body{margin:0;height:100%}iframe{display:block;border:0;width:100%;height:100dvh}p{margin:0;padding:2rem 1.25rem;font:1rem/1.5 system-ui,sans-serif}";

export const telegramPageDocument = ({
  lastValuesPath,
  currentSourcePath,
}: TelegramPageRoutes) =>
  `<!doctype html><html data-last-values-path="${escapeMarkup(lastValuesPath)}" data-current-source-path="${escapeMarkup(currentSourcePath)}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${telegramPolicy}"><meta name="referrer" content="no-referrer"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><title>Billy</title><style>${style}</style></head><body><p role="status">Opening the page…</p><script>${telegramScript}</script></body></html>`;
