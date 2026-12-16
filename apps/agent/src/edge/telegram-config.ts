import type { TelegramConfig } from "../channels/telegram/telegram-send.ts";

export const telegramConfigOf = (env: Env): TelegramConfig => ({
  apiUrl: env.TELEGRAM_API_URL,
  botToken: env.TELEGRAM_BOT_TOKEN,
  edgeUrl: env.EDGE_PUBLIC_URL,
});
