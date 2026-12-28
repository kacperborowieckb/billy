import { Console, Effect } from "effect";

import {
  alreadyOwnerText,
  linkRefusedText,
  inviteWelcomeText,
  letsGoLabel,
} from "../src/channels/telegram/owner-link-texts.ts";
import { onboardingQuestion } from "../src/onboarding/onboarding-question.ts";
import { readCostLimits, renderCostLimits } from "./cost-limit.ts";
import { settledDelivery } from "./delivery.ts";
import {
  flowCheck,
  shownMessage,
  startInviteStage,
  startOf,
} from "./invite-stage.ts";
import type { InviteStage, WelcomeButton } from "./invite-stage.ts";
import {
  addInvite,
  cancelInvite,
  listInvites,
  renderAddedInvite,
  renderInviteList,
} from "./invite.ts";
import { addOwner } from "./operator.ts";

const inviterName = "Alex";
const friendUserId = 636_363;
const secondPersonUserId = 737_373;
const existingOwnerUserId = 838_383;
const strangerUserId = 939_393;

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
    afterJoin.length === 1 && afterJoin[0]?.text === onboardingQuestion,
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
    linkRefusedText
  );
  yield* expectAnswer(
    "A second person presses the used button",
    press(secondPersonUserId, welcome),
    linkRefusedText
  );
  yield* expectAnswer(
    "A wrong link",
    write(secondPersonUserId, "/start not-an-invite"),
    linkRefusedText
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
    linkRefusedText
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
    "No model request for the first message",
    fakes.modelRequestOwnerTexts().length === 0,
    `the model got ${fakes.modelRequestOwnerTexts().length} requests`
  );
  yield* Console.log(
    "\nResult: the invite flow passed. One friend joined, with no model request."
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
