import { env } from "cloudflare:workers";

import { mobileChannelOf } from "../src/channels/app/mobile-channel.ts";
import { Channels } from "../src/channels/channels.ts";
import { telegramChannelOf } from "../src/channels/telegram/telegram-channel.ts";
import { recordedInTranscript } from "../src/channels/transcript-recorded-channel.ts";
import { fakeApp, fakeAppChannel } from "./fake-app-channel.ts";
import { fakeTelegram, fakeTelegramApiUrl } from "./fakes.ts";

export const fakeChannels = () =>
  Channels.layer({
    telegram: recordedInTranscript(
      telegramChannelOf({
        apiUrl: fakeTelegramApiUrl,
        botToken: env.TELEGRAM_BOT_TOKEN,
        edgeUrl: env.EDGE_PUBLIC_URL,
        fetch: fakeTelegram.fetch,
      })
    ),
    app: (sinks) =>
      fakeApp.usesMobileChannel ? mobileChannelOf(sinks) : fakeAppChannel,
  });
