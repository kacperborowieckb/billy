import { Console, Data, Effect } from "effect";

import {
  alreadyOwnerText,
  inviteRefusedText,
  inviteWelcomeText,
  letsGoLabel,
} from "../src/channels/telegram/invite-texts.ts";
import { readCostLimits, renderCostLimits } from "./cost-limit.ts";
import { settledDelivery } from "./delivery.ts";
import { fakeOnboardingQuestion } from "./fake-onboarding.ts";
import {
  addInvite,
  cancelInvite,
  listInvites,
  renderAddedInvite,
  renderInviteList,
} from "./invite.ts";
import { startLocalFakes } from "./local-fakes.ts";
import type { FakeTelegramMessage } from "./local-fakes.ts";
import { startLocalWorker, temporarySecrets } from "./local-worker.ts";
import { addOwner } from "./operator.ts";
import { pressTelegramButton, sendTelegramUpdate } from "./telegram-update.ts";

const inviterName = "Alex";
const friendUserId = 636_363;
const secondPersonUserId = 737_373;
const existingOwnerUserId = 838_383;
const strangerUserId = 939_393;

class InviteFlowFailed extends Data.TaggedError("InviteFlowFailed")<{
  readonly step: string;
  readonly detail: string;
}> {
  override get message() {
    return `The invite flow failed at "${this.step}": ${this.detail}`;
  }
}

const flowCheck = (step: string, holds: boolean, detail: string) =>
  holds ? Effect.void : Effect.fail(new InviteFlowFailed({ step, detail }));

const shownMessage = ({ text, buttons = [] }: FakeTelegramMessage) =>
  `"${text}"${buttons.map((button) => ` [${button.text}]`).join("")}`;

const startOf = (link: string) =>
  `/start ${new URL(link).searchParams.get("start")}`;

interface WelcomeButton {
  readonly messageId: number;
  readonly joinData: string;
}

const startInviteStage = Effect.fnUntraced(function* startInviteStage() {
  const fakes = yield* startLocalFakes();
  const secrets = temporarySecrets();
  const workerUrl = yield* startLocalWorker({
    vars: {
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

  const write = (userId: number, text: string) => {
    updateId += 1;
    return sendTelegramUpdate({
      ...webhook,
      update: { updateId, messageId: 5000 + updateId, userId, text },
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

  return { fakes, instance, write, press, expectAnswer };
});

type InviteStage = Effect.Success<ReturnType<typeof startInviteStage>>;

const makeInvite = Effect.fnUntraced(function* makeInvite({
  instance,
}: InviteStage) {
  yield* Console.log("\n== 1. Invite");
  const invite = yield* addInvite(instance, {
    friendLabel: "Robin",
    inviterName,
  });
  yield* Console.log(renderAddedInvite(invite));
  return invite.link;
});

const openLink = Effect.fnUntraced(function* openLink(
  { fakes, instance, write, expectAnswer }: InviteStage,
  link: string
) {
  yield* Console.log("\n== 2. Open the link");
  const [welcome] = yield* expectAnswer(
    "The friend opens the link",
    write(friendUserId, startOf(link)),
    inviteWelcomeText(inviterName)
  );
  const button = welcome?.buttons?.[0];
  yield* flowCheck(
    "Button",
    button?.text === letsGoLabel,
    `the button is ${button?.text}`
  );
  const beforeTap = yield* listInvites(instance);
  yield* flowCheck(
    "Before the tap",
    beforeTap.invites[0]?.state === "waiting" &&
      fakes.modelRequestOwnerTexts().length === 0,
    renderInviteList(beforeTap)
  );
  yield* Console.log(
    `Before the tap: invite ${beforeTap.invites[0]?.state}, model requests ${fakes.modelRequestOwnerTexts().length}`
  );
  return {
    messageId: welcome?.messageId ?? 0,
    joinData: button?.callback_data ?? "",
  };
});

const joinWithTwoTaps = Effect.fnUntraced(function* joinWithTwoTaps(
  { fakes, instance, press }: InviteStage,
  welcome: WelcomeButton
) {
  yield* Console.log("\n== 3. Tap Let's go twice");
  const tap = press(friendUserId, welcome);
  const secondTap = press(friendUserId, welcome);
  const sentBeforeTap = fakes.sentTelegramMessages().length;
  yield* Effect.all([tap, secondTap], { concurrency: "unbounded" });
  const afterTap = yield* listInvites(instance);
  const ownerId = afterTap.invites[0]?.ownerId ?? "";
  yield* flowCheck(
    "Joined",
    afterTap.invites[0]?.state === "joined" && ownerId !== "",
    renderInviteList(afterTap)
  );
  yield* settledDelivery({
    ...instance,
    ownerId,
    messageId: welcome.messageId,
    timeout: "30 seconds",
  });
  const afterJoin = fakes.sentTelegramMessages().slice(sentBeforeTap);
  yield* flowCheck(
    "First onboarding message",
    afterJoin.length === 1 && afterJoin[0]?.text === fakeOnboardingQuestion,
    `Telegram got ${JSON.stringify(afterJoin)}`
  );
  yield* Console.log(
    `First onboarding message: ${afterJoin.map(shownMessage).join(", ")}`
  );
  yield* Console.log(renderInviteList(afterTap));
  yield* Console.log(
    renderCostLimits(yield* readCostLimits({ ...instance, ownerId }))
  );
});

const tryRefusedLinks = Effect.fnUntraced(function* tryRefusedLinks(
  { instance, write, press, expectAnswer }: InviteStage,
  { usedLink, welcome }: { usedLink: string; welcome: WelcomeButton }
) {
  yield* Console.log("\n== 4. Refused links");
  yield* expectAnswer(
    "A second person opens the used link",
    write(secondPersonUserId, startOf(usedLink)),
    inviteRefusedText
  );
  yield* expectAnswer(
    "A second person presses the used button",
    press(secondPersonUserId, welcome),
    inviteRefusedText
  );
  yield* expectAnswer(
    "A wrong link",
    write(secondPersonUserId, "/start not-an-invite"),
    inviteRefusedText
  );
  const unused = yield* addInvite(instance, {
    friendLabel: "Sam",
    inviterName,
  });
  yield* addOwner({ ...instance, telegramUserId: existingOwnerUserId });
  yield* expectAnswer(
    "An existing Owner opens an unused link",
    write(existingOwnerUserId, startOf(unused.link)),
    alreadyOwnerText
  );
  const stillUnused = yield* listInvites(instance);
  yield* flowCheck(
    "The link stays unused",
    stillUnused.invites[1]?.state === "waiting",
    renderInviteList(stillUnused)
  );
  yield* cancelInvite(instance, unused.inviteId);
  yield* expectAnswer(
    "A person opens the cancelled link",
    write(secondPersonUserId, startOf(unused.link)),
    inviteRefusedText
  );
  yield* expectAnswer(
    "A person with no link writes",
    write(strangerUserId, "/start"),
    undefined
  );
});

const showResult = Effect.fnUntraced(function* showResult({
  fakes,
  instance,
}: InviteStage) {
  yield* Console.log("\n== 5. List");
  yield* Console.log(renderInviteList(yield* listInvites(instance)));
  yield* flowCheck(
    "Model requests",
    fakes.modelRequestOwnerTexts().length === 1,
    `the model got ${fakes.modelRequestOwnerTexts().length} requests`
  );
  yield* Console.log(
    "\nResult: the invite flow passed. One friend joined, with one model request."
  );
});

export const runInviteFlow = Effect.gen(function* runInviteFlowEffect() {
  const stage = yield* startInviteStage();
  const link = yield* makeInvite(stage);
  const welcome = yield* openLink(stage, link);
  yield* joinWithTwoTaps(stage, welcome);
  yield* tryRefusedLinks(stage, { usedLink: link, welcome });
  yield* showResult(stage);
}).pipe(Effect.scoped);
