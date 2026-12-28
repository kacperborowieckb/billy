import { Console, Effect } from "effect";

import {
  alreadyOwnerText,
  claimWelcomeText,
  linkRefusedText,
} from "../src/channels/telegram/owner-link-texts.ts";
import { onboardingQuestion } from "../src/onboarding/onboarding-question.ts";
import {
  makeClaimLink,
  readClaim,
  renderClaim,
  waitForClaim,
  waitForFirstMessage,
} from "./claim.ts";
import {
  directoryRows,
  directorySql,
  flowCheck,
  shownMessage,
  startInviteStage,
  startOf,
} from "./invite-stage.ts";
import type { InviteStage, WelcomeButton } from "./invite-stage.ts";
import { addOwner } from "./operator.ts";

const firstPersonUserId = 636_363;
const secondPersonUserId = 737_373;
const strangerUserId = 838_383;
const waitTimeout = "30 seconds";
const quietPeriod = "3 seconds";

const claimSql = "SELECT * FROM first_owner_claim";

const codeOf = (link: string) =>
  (new URL(link).searchParams.get("start") ?? "").replace(/^claim_/u, "");

const expectState = Effect.fnUntraced(function* expectState(
  { instance }: InviteStage,
  step: string,
  wanted: string
) {
  const claim = yield* readClaim(instance);
  yield* flowCheck(step, claim.state === wanted, renderClaim(claim));
  yield* Console.log(`${step}: ${renderClaim(claim)}`);
});

const openAndGetButton = Effect.fnUntraced(function* openAndGetButton(
  { write, expectAnswer }: InviteStage,
  { person, userId, link }: { person: string; userId: number; link: string }
) {
  const [welcome] = yield* expectAnswer(
    `The ${person} person opens the link`,
    write(userId, startOf(link)),
    claimWelcomeText
  );
  return {
    messageId: welcome?.messageId ?? 0,
    joinData: welcome?.buttons?.[0]?.callback_data ?? "",
  } satisfies WelcomeButton;
});

const makeLinks = Effect.fnUntraced(function* makeLinks(stage: InviteStage) {
  const { instance, write, expectAnswer } = stage;
  yield* Console.log("\n== 1. Make the link");
  yield* expectState(stage, "Before the link", "no_link");
  const lost = yield* makeClaimLink(instance);
  const replacement = yield* makeClaimLink(instance);
  yield* expectAnswer(
    "A person opens the lost link after a new one replaced it",
    write(strangerUserId, startOf(lost.link)),
    linkRefusedText
  );
  yield* directorySql(
    stage,
    "UPDATE first_owner_claim SET expires_at = '2020-01-01T00:00:00.000Z'"
  );
  yield* expectState(stage, "After the expiry", "expired");
  yield* expectAnswer(
    "A person opens the expired link",
    write(strangerUserId, startOf(replacement.link)),
    linkRefusedText
  );
  const { link } = yield* makeClaimLink(instance);
  yield* expectState(stage, "A new link", "waiting");
  const stored = JSON.stringify(yield* directoryRows(stage, claimSql));
  yield* flowCheck(
    "The Directory stores only the hash",
    stored.includes("code_hash") && !stored.includes(codeOf(link)),
    stored
  );
  yield* Console.log("The Directory holds one claim row with no code");
  return link;
});

const claimAtTheSameTime = Effect.fnUntraced(function* claimAtTheSameTime(
  stage: InviteStage,
  link: string
) {
  const { fakes, instance, press } = stage;
  yield* Console.log("\n== 2. Two people open the link and tap at once");
  const first = yield* openAndGetButton(stage, {
    person: "first",
    userId: firstPersonUserId,
    link,
  });
  const second = yield* openAndGetButton(stage, {
    person: "second",
    userId: secondPersonUserId,
    link,
  });
  yield* flowCheck(
    "No model request before the tap",
    fakes.modelRequestOwnerTexts().length === 0,
    `the model got ${fakes.modelRequestOwnerTexts().length} requests`
  );
  const sentBefore = fakes.sentTelegramMessages().length;
  yield* Effect.all(
    [press(firstPersonUserId, first), press(secondPersonUserId, second)],
    { concurrency: "unbounded" }
  );
  const { ownerId } = yield* waitForClaim({
    ...instance,
    timeout: waitTimeout,
  });
  yield* waitForFirstMessage({ ...instance, timeout: waitTimeout });
  const answers = fakes.sentTelegramMessages().slice(sentBefore);
  const winner = answers.find(({ text }) => text === onboardingQuestion);
  const refused = answers.find(({ text }) => text === linkRefusedText);
  yield* flowCheck(
    "One Owner, one refusal",
    answers.length === 2 &&
      winner !== undefined &&
      refused !== undefined &&
      winner.chatId !== refused.chatId,
    JSON.stringify(answers)
  );
  const owners = yield* directoryRows(stage, "SELECT owner_id FROM owners");
  yield* flowCheck("One Owner row", owners.length === 1, `${owners.length}`);
  yield* Console.log(
    `Telegram got ${answers.map(shownMessage).join(" and ")}. The Directory has 1 Owner: ${ownerId}`
  );
  yield* expectState(stage, "After the tap", "claimed");
  return winner?.chatId === firstPersonUserId
    ? { ownerUserId: firstPersonUserId, otherUserId: secondPersonUserId, first }
    : {
        ownerUserId: secondPersonUserId,
        otherUserId: firstPersonUserId,
        first: second,
      };
});

const tryDeadLinks = Effect.fnUntraced(function* tryDeadLinks(
  stage: InviteStage,
  link: string,
  {
    ownerUserId,
    otherUserId,
    first: button,
  }: Effect.Success<ReturnType<typeof claimAtTheSameTime>>
) {
  const { fakes, instance, write, press, expectAnswer } = stage;
  yield* Console.log("\n== 3. After the claim");
  yield* expectAnswer(
    "The Owner taps again",
    press(ownerUserId, button).pipe(Effect.andThen(Effect.sleep(quietPeriod))),
    undefined
  );
  yield* expectAnswer(
    "The Owner opens the link again",
    write(ownerUserId, startOf(link)),
    alreadyOwnerText
  );
  yield* expectAnswer(
    "Another person opens the used link",
    write(otherUserId, startOf(link)),
    linkRefusedText
  );
  yield* expectAnswer(
    "Another person presses the used button",
    press(otherUserId, button),
    linkRefusedText
  );
  yield* expectAnswer(
    "A wrong claim link",
    write(otherUserId, `/start claim_${"A".repeat(43)}`),
    linkRefusedText
  );
  const refusal = yield* makeClaimLink(instance).pipe(Effect.flip);
  yield* flowCheck(
    "No new link on an Instance with an Owner",
    refusal._tag === "ClaimFailed" && refusal.reason === "has_owner",
    refusal.message
  );
  yield* Console.log(`A new claim link: ${refusal.message}`);
  yield* flowCheck(
    "No model request for the first message",
    fakes.modelRequestOwnerTexts().length === 0,
    `the model got ${fakes.modelRequestOwnerTexts().length} requests`
  );
});

const claimFromStartToEnd = Effect.gen(function* claimFromStartToEndEffect() {
  const stage = yield* startInviteStage();
  const link = yield* makeLinks(stage);
  const claimed = yield* claimAtTheSameTime(stage, link);
  yield* tryDeadLinks(stage, link, claimed);
}).pipe(Effect.scoped);

const openAfterAnOwnerCame = Effect.gen(function* openAfterAnOwnerCameEffect() {
  const stage = yield* startInviteStage();
  const { instance, write, expectAnswer, press } = stage;
  yield* Console.log("\n== 4. An unused link on an Instance with an Owner");
  const { link } = yield* makeClaimLink(instance);
  const button = yield* openAndGetButton(stage, {
    person: "first",
    userId: firstPersonUserId,
    link,
  });
  yield* addOwner({ ...instance, telegramUserId: secondPersonUserId });
  yield* expectState(stage, "After owner add", "owned_without_claim");
  yield* expectAnswer(
    "The person taps the button",
    press(firstPersonUserId, button),
    linkRefusedText
  );
  yield* expectAnswer(
    "The person opens the link",
    write(firstPersonUserId, startOf(link)),
    linkRefusedText
  );
}).pipe(Effect.scoped);

export const runClaimFlow = claimFromStartToEnd.pipe(
  Effect.andThen(openAfterAnOwnerCame),
  Effect.andThen(
    Console.log(
      "\nResult: the claim flow passed. One person became the first Owner, with no model request."
    )
  )
);
