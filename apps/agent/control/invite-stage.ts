import { Console, Data, Effect } from "effect";

import { startLocalFakes } from "./local-fakes.ts";
import type { FakeTelegramMessage } from "./local-fakes.ts";
import {
  localBindingsOf,
  startInspectableWorker,
  temporarySecrets,
} from "./local-worker.ts";
import { pressTelegramButton, sendTelegramUpdate } from "./telegram-update.ts";

class FlowFailed extends Data.TaggedError("FlowFailed")<{
  readonly step: string;
  readonly detail: string;
}> {
  override get message() {
    return `The flow failed at "${this.step}": ${this.detail}`;
  }
}

export const flowCheck = (step: string, holds: boolean, detail: string) =>
  holds ? Effect.void : Effect.fail(new FlowFailed({ step, detail }));

export const shownMessage = ({ text, buttons = [] }: FakeTelegramMessage) =>
  `"${text}"${buttons.map((button) => ` [${button.text}]`).join("")}`;

export const startOf = (link: string) =>
  `/start ${new URL(link).searchParams.get("start")}`;

export interface WelcomeButton {
  readonly messageId: number;
  readonly joinData: string;
}

export const startInviteStage = Effect.fnUntraced(function* startInviteStage(
  vars: Readonly<Record<string, string>> = {}
) {
  const fakes = yield* startLocalFakes();
  const secrets = temporarySecrets();
  const { url: workerUrl, worker } = yield* startInspectableWorker({
    vars: {
      ...vars,
      TELEGRAM_API_URL: fakes.telegramApiUrl,
      AI_GATEWAY_URL: fakes.aiGatewayUrl,
    },
    secrets,
  });
  const instance = {
    workerUrl: workerUrl.origin,
    token: secrets.OPERATOR_TOKEN,
  };
  const webhook = { workerUrl, webhookSecret: secrets.TELEGRAM_WEBHOOK_SECRET };
  let updateId = 0;

  const textsWhile = Effect.fnUntraced(function* textsWhile<E, R>(
    work: Effect.Effect<unknown, E, R>
  ) {
    const before = fakes.sentTelegramMessages().length;
    yield* work;
    return fakes.sentTelegramMessages().slice(before);
  });

  const write = (userId: number, text: string, fileFields?: object) => {
    updateId += 1;
    return sendTelegramUpdate({
      ...webhook,
      update: {
        updateId,
        messageId: 5000 + updateId,
        userId,
        text,
        fileFields,
      },
    });
  };

  const press = (userId: number, { messageId, joinData }: WelcomeButton) => {
    updateId += 1;
    return pressTelegramButton({
      ...webhook,
      press: { updateId, userId, messageId, data: joinData },
    });
  };

  const expectAnswer = Effect.fnUntraced(function* expectAnswer<E, R>(
    step: string,
    work: Effect.Effect<unknown, E, R>,
    wanted: string | undefined
  ) {
    const answers = yield* textsWhile(work);
    const texts = answers.map(({ text }) => text);
    yield* flowCheck(
      step,
      wanted === undefined
        ? texts.length === 0
        : texts.length === 1 && texts[0] === wanted,
      `Telegram got ${JSON.stringify(texts)}`
    );
    yield* Console.log(
      `${step}: ${answers.map(shownMessage).join(", ") || "no answer"}`
    );
    return answers;
  });

  yield* Console.log(
    `Local Worker: ${workerUrl.origin} (temporary storage, fake Telegram, fake model, no network)`
  );

  return { fakes, instance, worker, write, press, expectAnswer };
});

export type InviteStage = Effect.Success<ReturnType<typeof startInviteStage>>;

export const directorySql = ({ worker }: InviteStage, sql: string) =>
  Effect.promise(async () => {
    const { DIRECTORY } = await localBindingsOf(worker);
    await DIRECTORY.prepare(sql).run();
  });

export const directoryRows = ({ worker }: InviteStage, sql: string) =>
  Effect.promise(async () => {
    const { DIRECTORY } = await localBindingsOf(worker);
    const { results } = await DIRECTORY.prepare(sql).all();
    return results;
  });
