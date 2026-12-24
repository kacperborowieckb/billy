import { telegramScript, telegramStyle } from "./generated/telegram.ts";
import { escapeMarkup } from "./markup.ts";
import { telegramPolicy } from "./telegram-policy.ts";

export interface TelegramPageRoutes {
  readonly lastValuesPath: string;
  readonly currentSourcePath: string;
  readonly updatePath: string;
  readonly sharePath: string;
  readonly askPath: string;
}

export { telegramPolicy } from "./telegram-policy.ts";

export const telegramPageDocument = ({
  lastValuesPath,
  currentSourcePath,
  updatePath,
  sharePath,
  askPath,
}: TelegramPageRoutes) =>
  `<!doctype html><html data-last-values-path="${escapeMarkup(lastValuesPath)}" data-current-source-path="${escapeMarkup(currentSourcePath)}" data-share-path="${escapeMarkup(sharePath)}" data-ask-path="${escapeMarkup(askPath)}" data-update-path="${escapeMarkup(updatePath)}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${telegramPolicy}"><meta name="referrer" content="no-referrer"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><title>Billy</title><style>${telegramStyle}</style></head><body><p class="opening" role="status">Opening the page…</p><script>${telegramScript}</script></body></html>`;
