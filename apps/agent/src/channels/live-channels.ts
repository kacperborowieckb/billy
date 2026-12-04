import { HttpUrl, NonEmpty } from "../config-values.ts";
import { Channels } from "./channels.ts";
import { telegramChannelOf } from "./telegram/telegram-channel.ts";
import { unbuiltChannel } from "./unbuilt-channel.ts";

export const channelEnvFields = {
  TELEGRAM_API_URL: HttpUrl,
  TELEGRAM_BOT_TOKEN: NonEmpty,
};

interface ChannelConfig {
  readonly TELEGRAM_API_URL: string;
  readonly TELEGRAM_BOT_TOKEN: string;
}

export const channelSecretsOf = (config: ChannelConfig, env: Env) => [
  config.TELEGRAM_BOT_TOKEN,
  env.TELEGRAM_WEBHOOK_SECRET,
];

export const liveChannels = (config: ChannelConfig, env: Env) =>
  Channels.layer({
    telegram: telegramChannelOf({
      apiUrl: config.TELEGRAM_API_URL,
      botToken: config.TELEGRAM_BOT_TOKEN,
      edgeUrl: env.EDGE_PUBLIC_URL,
    }),
    app: unbuiltChannel("app"),
  });
