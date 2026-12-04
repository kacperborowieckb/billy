import { HttpUrl, NonEmpty } from "../config-values.ts";
import { mobileChannelOf } from "./app/mobile-channel.ts";
import { Channels } from "./channels.ts";
import { telegramChannelOf } from "./telegram/telegram-channel.ts";
import { recordedInTranscript } from "./transcript-recorded-channel.ts";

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
    telegram: recordedInTranscript(
      telegramChannelOf({
        apiUrl: config.TELEGRAM_API_URL,
        botToken: config.TELEGRAM_BOT_TOKEN,
        edgeUrl: env.EDGE_PUBLIC_URL,
      })
    ),
    app: mobileChannelOf,
  });
