import { DateTime, Effect, Option } from "effect";

import {
  alreadyOwnerText,
  claimWelcomeText,
  inviteWelcomeText,
  letsGoLabel,
  linkRefusedText,
} from "../channels/telegram/owner-link-texts.ts";
import type {
  OwnerLinkOpened,
  OwnerLinkPressed,
  OwnerLinkUpdate,
} from "../channels/telegram/owner-link-update.ts";
import { ownerLinkCallbackData } from "../channels/telegram/owner-link.ts";
import type { OwnerLinkKind } from "../channels/telegram/owner-link.ts";
import { answerPress } from "../channels/telegram/telegram-approval-answer.ts";
import { telegramChannelName } from "../channels/telegram/telegram-channel.ts";
import { telegramIdentity } from "../channels/telegram/telegram-identity.ts";
import { sendPart } from "../channels/telegram/telegram-send.ts";
import type { TelegramPart } from "../channels/telegram/telegram-send.ts";
import { Directory } from "../directory/directory.ts";
import type { OwnerJoin } from "../directory/owner-join.ts";
import type { OwnerId } from "../owner-id.ts";
import { personalAgentFor } from "../personal-agent/personal-agent.ts";
import { sha256Hex } from "../sha256-hex.ts";
import { isOverLimit } from "./client-limits.ts";
import { recordRefusal } from "./refusal-metric.ts";
import { startWithGuessedTimeZone } from "./starting-time-zone.ts";
import { telegramConfigOf } from "./telegram-config.ts";

const sendFixedText = Effect.fnUntraced(function* sendFixedText(
  env: Env,
  message: TelegramPart
) {
  const delivery = yield* sendPart(telegramConfigOf(env), message);
  if (delivery._tag === "Failed") {
    yield* Effect.logWarning("The text of an Owner link was not sent").pipe(
      Effect.annotateLogs({ httpStatus: delivery.httpStatus })
    );
  }
});

const welcomeTextOf = Effect.fnUntraced(function* welcomeTextOf(
  kind: OwnerLinkKind,
  codeHash: string
) {
  const directory = yield* Directory;
  const now = DateTime.formatIso(yield* DateTime.now);
  if (kind === "claim") {
    return (yield* directory.isClaimUsable(codeHash, now))
      ? Option.some(claimWelcomeText)
      : Option.none();
  }
  const invite = yield* directory.findUsableInvite(codeHash, now);
  return Option.map(invite, ({ inviterName }) =>
    inviteWelcomeText(inviterName)
  );
});

const joinWith = Effect.fnUntraced(function* joinWith(
  kind: OwnerLinkKind,
  join: OwnerJoin
) {
  const directory = yield* Directory;
  return yield* kind === "claim"
    ? directory.joinWithClaim(join)
    : directory.joinWithInvite(join);
});

const startOnboarding = Effect.fnUntraced(function* startOnboarding(
  env: Env,
  ownerId: OwnerId,
  { codeHash, press }: { codeHash: string; press: OwnerLinkPressed }
) {
  const sentAt = DateTime.formatIso(yield* DateTime.now);
  yield* Effect.tryPromise(async () => {
    const personalAgent = await personalAgentFor(env.PERSONAL_AGENT, ownerId);
    await personalAgent.receive({
      _tag: "OwnerMessage",
      channel: telegramChannelName,
      channelUpdateId: `${press.link.kind}:${codeHash}`,
      conversationId: press.conversationId,
      channelMessageId: press.channelMessageId,
      text: letsGoLabel,
      sentAt,
    });
  });
});

const answerOpened = Effect.fnUntraced(function* answerOpened(
  { link, conversationId }: OwnerLinkOpened,
  env: Env,
  { isOwner, startedAt }: { isOwner: boolean; startedAt: number }
) {
  if (isOwner) {
    yield* sendFixedText(env, { conversationId, text: alreadyOwnerText });
    return;
  }
  const welcomeText = yield* welcomeTextOf(
    link.kind,
    yield* sha256Hex(link.code)
  );
  if (Option.isNone(welcomeText)) {
    yield* recordRefusal("unknown_sender", undefined, startedAt);
    yield* sendFixedText(env, { conversationId, text: linkRefusedText });
    return;
  }
  yield* sendFixedText(env, {
    conversationId,
    text: welcomeText.value,
    keyboard: [
      [{ text: letsGoLabel, callback_data: ownerLinkCallbackData(link) }],
    ],
  });
});

const answerPressed = Effect.fnUntraced(function* answerPressed(
  press: OwnerLinkPressed,
  env: Env,
  startedAt: number
) {
  const { link, conversationId, pressId, senderId } = press;
  const codeHash = yield* sha256Hex(link.code);
  const join = yield* joinWith(link.kind, {
    codeHash,
    channelIdentity: telegramIdentity(senderId),
    now: DateTime.formatIso(yield* DateTime.now),
  });
  if (join._tag === "Joined") {
    yield* startWithGuessedTimeZone(env, join.ownerId, {
      kind: link.kind,
      codeHash,
    });
    yield* startOnboarding(env, join.ownerId, { codeHash, press });
  } else if (join._tag === "AlreadyOwner") {
    yield* sendFixedText(env, { conversationId, text: alreadyOwnerText });
  } else {
    yield* recordRefusal("unknown_sender", undefined, startedAt);
    yield* sendFixedText(env, { conversationId, text: linkRefusedText });
  }
  yield* answerPress(telegramConfigOf(env))({ pressId });
});

export const answerOwnerLink = Effect.fnUntraced(function* answerOwnerLink(
  update: OwnerLinkUpdate,
  env: Env,
  startedAt: number
) {
  const directory = yield* Directory;
  const owner = yield* directory.findOwnerOnPrimary(
    telegramIdentity(update.senderId)
  );
  if (Option.isSome(owner) && owner.value.status !== "active") {
    yield* recordRefusal("owner_not_active", owner.value.ownerId, startedAt);
    return;
  }
  if (
    Option.isNone(owner) &&
    (yield* isOverLimit(
      env.PAIRING_RATE_LIMIT,
      `invite:${update.senderId}`,
      startedAt
    ))
  ) {
    return;
  }
  yield* update._tag === "Opened"
    ? answerOpened(update, env, { isOwner: Option.isSome(owner), startedAt })
    : answerPressed(update, env, startedAt);
});
