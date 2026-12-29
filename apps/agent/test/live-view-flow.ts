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
import { expect } from "vitest";

import { textInFakePicture } from "../browser-trial/test-site/fake-browser-engine.ts";
import { testSitePath } from "../browser-trial/test-site/test-site.ts";
import { finishJobToolName } from "../src/background-job/job-turn-tools.ts";
import { startBackgroundJobToolName } from "../src/background-job/start-background-job-tool-name.ts";
import { runBrowserTaskToolName } from "../src/browser-task/browser-task-names.ts";
import { scriptJobModel } from "./fake-job-model.ts";
import type { ScriptedJobStep } from "./fake-job-model.ts";
import type { fakeOwnerBrowser } from "./fake-owner-browser.ts";
import { fakeTelegram, scriptModel } from "./fakes.ts";
import {
  cardNumber,
  endQuietly,
  keepWorking,
  offerForm,
  prepareBooking,
  rowsOf,
  startFormJob,
  step,
  waitFor,
  waitForText,
} from "./form-card-flow.ts";
import {
  addOwner,
  sendToEdge,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";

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
    if (watchPass !== undefined) {
      this.#proof = `${watchPassScheme}${watchPass}`;
    }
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

export const endedText =
  "This work ended. If it has a result, the result is in the chat.";
const flatsUrl = `https://site.test${testSitePath}/flats`;
const flat = "Flat by the park: 2 rooms, 2800 zł";
const flatsJob: readonly ScriptedJobStep[] = [
  step(runBrowserTaskToolName, {
    goal: "Find it on the site",
    startUrl: flatsUrl,
    locale: "en-GB",
  }),
  step("type_text", { element: 1, text: "3000" }),
  step("click", { element: 3 }),
  step("finish", { result: "found", quotes: [flat], answer: "2800 zł." }),
  step(finishJobToolName, { result: "One flat fits." }),
];

export const startFlatsJob = async (telegramUserId: number) => {
  const ownerId = await addOwner(telegramUserId);
  scriptJobModel(flatsJob);
  scriptModel([
    { callTool: startBackgroundJobToolName, input: {} },
    { say: "I am on it." },
  ]);
  await telegramWebhook(
    textUpdate({ fromUserId: telegramUserId, text: "Look at the flats" })
  );
  await waitForText("I am on it.");
  return ownerId;
};

type Held = ReturnType<typeof fakeOwnerBrowser.holdNext>;

export const isHeldAt = (held: Held) =>
  waitFor(() => expect(held.hasArrived()).toBe(true));

export const jobStatusOf = async (ownerId: string) => {
  const [job] = await rowsOf(ownerId, "SELECT status FROM background_jobs");
  return job?.["status"];
};

const offered = [...prepareBooking(), offerForm(1), keepWorking];

export const startHeldForm = async (telegramUserId: number) => {
  const ownerId = await startFormJob(telegramUserId, [
    ...offered,
    endQuietly(1),
  ]);
  return { ownerId, card: await cardNumber(1) };
};

export const suspend = (ownerId: string) =>
  env.DIRECTORY.prepare(
    "UPDATE owners SET status = 'suspended' WHERE owner_id = ?"
  )
    .bind(ownerId)
    .run();

export const notAllowed = { status: 401, body: { refusal: "not_allowed" } };
export const noSuchJob = { status: 404, body: { refusal: "no_such_job" } };
