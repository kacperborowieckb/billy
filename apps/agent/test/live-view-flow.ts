import {
  changedTelegramLogin,
  oldTelegramLogin,
  validTelegramLogin,
} from "@repo/billy-page/bench/telegram-login";
import {
  jobIdParameter,
  openLiveViewPath,
  stopLiveViewPath,
  StopLiveViewAnswerSchema,
  watchLiveViewPath,
  WatchLiveViewAnswerSchema,
  watchPassScheme,
} from "@repo/contracts/live-view";
import type { LiveView } from "@repo/contracts/live-view";
import { env } from "cloudflare:test";
import { Schema } from "effect";

import { textInFakePicture } from "../browser-trial/test-site/fake-browser-engine.ts";
import { fakeTelegram } from "./fakes.ts";
import { sendToEdge } from "./telegram-requests.ts";

const bytesOfBase64 = Schema.decodeSync(Schema.Uint8ArrayFromBase64);

const loginPartsOf = (telegramUserId: number, signedAt = new Date()) => ({
  telegramUserId,
  botToken: env.TELEGRAM_BOT_TOKEN,
  signedAt,
});

export const liveViewUrlOf = (jobId: string) =>
  `${env.EDGE_PUBLIC_URL}${openLiveViewPath}?${jobIdParameter}=${jobId}`;

export const loginOf = async (telegramUserId: number, signedAt?: Date) =>
  `tma ${await validTelegramLogin(loginPartsOf(telegramUserId, signedAt))}`;

export const oldLoginOf = async (telegramUserId: number) =>
  `tma ${await oldTelegramLogin(loginPartsOf(telegramUserId))}`;

export const loginChangedTo = async (telegramUserId: number) =>
  `tma ${await changedTelegramLogin(loginPartsOf(telegramUserId + 1), telegramUserId)}`;

export const loginOfOtherBot = async (telegramUserId: number) =>
  `tma ${await validTelegramLogin({ ...loginPartsOf(telegramUserId), botToken: "1:other" })}`;

export const askLiveView = (
  path: string,
  proof: string | undefined,
  body: object
) =>
  sendToEdge(
    new Request(`https://agent.test${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "CF-Connecting-IP": crypto.randomUUID(),
        ...(proof === undefined ? {} : { Authorization: proof }),
      },
      body: JSON.stringify(body),
    })
  );

export const answerTo = async (
  path: string,
  proof: string | undefined,
  body: object
) => {
  const response = await askLiveView(path, proof, body);
  return { status: response.status, body: await response.json() };
};

const watchedButtons = () =>
  fakeTelegram.sent
    .flatMap(({ body }) => body.reply_markup?.inline_keyboard.flat() ?? [])
    .flatMap(({ web_app }) => (web_app === undefined ? [] : [web_app.url]))
    .filter((url) => url.includes(openLiveViewPath));

export const shownJobId = () =>
  new URL(watchedButtons().at(-1) ?? "").searchParams.get(jobIdParameter) ?? "";

export const textInView = (view: LiveView) =>
  view._tag === "Live" && view.picture?.jpegBase64 !== undefined
    ? textInFakePicture(bytesOfBase64(view.picture.jpegBase64))
    : "";

export class Viewer {
  readonly jobId: string;
  readonly views: LiveView[] = [];
  #proof: string;
  #seenPictureId: string | undefined;

  constructor(login: string, jobId = shownJobId()) {
    this.#proof = login;
    this.jobId = jobId;
  }

  get proof() {
    return this.#proof;
  }

  async next(): Promise<LiveView> {
    const response = await askLiveView(watchLiveViewPath, this.#proof, {
      jobId: this.jobId,
      ...(this.#seenPictureId === undefined
        ? {}
        : { seenPictureId: this.#seenPictureId }),
    });
    const { view, watchPass } = Schema.decodeUnknownSync(
      WatchLiveViewAnswerSchema
    )(await response.json());
    this.#proof = `${watchPassScheme}${watchPass}`;
    if (view._tag === "Live") {
      this.#seenPictureId = view.picture?.pictureId ?? this.#seenPictureId;
    }
    this.views.push(view);
    return view;
  }

  async stop() {
    const response = await askLiveView(stopLiveViewPath, this.#proof, {
      jobId: this.jobId,
    });
    return Schema.decodeUnknownSync(StopLiveViewAnswerSchema)(
      await response.json()
    ).text;
  }

  async untilEnd() {
    let view = await this.next();
    while (view._tag !== "Ended") {
      // oxlint-disable-next-line no-await-in-loop
      view = await this.next();
    }
    return view;
  }
}

export const viewerOf = async (telegramUserId: number, jobId?: string) =>
  new Viewer(await loginOf(telegramUserId), jobId);
