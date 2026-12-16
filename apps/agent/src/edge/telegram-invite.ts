import { DateTime, Effect, Option } from "effect";

import { joinCallbackData } from "../channels/telegram/invite-link.ts";
import {
  alreadyOwnerText,
  inviteRefusedText,
  inviteWelcomeText,
  letsGoLabel,
} from "../channels/telegram/invite-texts.ts";
import type {
  InviteJoinPressed,
  InviteOpened,
  InviteUpdate,
} from "../channels/telegram/invite-update.ts";
import { answerPress } from "../channels/telegram/telegram-approval-answer.ts";
import { telegramChannelName } from "../channels/telegram/telegram-channel.ts";
import { telegramIdentity } from "../channels/telegram/telegram-identity.ts";
import { sendPart } from "../channels/telegram/telegram-send.ts";
import type {
  TelegramConfig,
  TelegramPart,
} from "../channels/telegram/telegram-send.ts";
import { Directory } from "../directory/directory.ts";
import type { OwnerId } from "../owner-id.ts";
import { personalAgentFor } from "../personal-agent/personal-agent.ts";
import { sha256Hex } from "../sha256-hex.ts";
import { isOverLimit } from "./client-limits.ts";
import { recordRefusal } from "./refusal-metric.ts";

const telegramConfigOf = (env: Env): TelegramConfig => ({
  apiUrl: env.TELEGRAM_API_URL,
  botToken: env.TELEGRAM_BOT_TOKEN,
  edgeUrl: env.EDGE_PUBLIC_URL,
});

const sendFixedText = Effect.fnUntraced(function* sendFixedText(
  env: Env,
  message: TelegramPart
) {
  const delivery = yield* sendPart(telegramConfigOf(env), message);
  if (delivery._tag === "Failed") {
    yield* Effect.logWarning("An invite text was not sent").pipe(
      Effect.annotateLogs({ httpStatus: delivery.httpStatus })
    );
  }
});

const startOnboarding = Effect.fnUntraced(function* startOnboarding(
  env: Env,
  ownerId: OwnerId,
  { codeHash, press }: { codeHash: string; press: InviteJoinPressed }
) {
  const sentAt = DateTime.formatIso(yield* DateTime.now);
  yield* Effect.tryPromise(async () => {
    const personalAgent = await personalAgentFor(env.PERSONAL_AGENT, ownerId);
    await personalAgent.receive({
      _tag: "OwnerMessage",
      channel: telegramChannelName,
      channelUpdateId: `invite:${codeHash}`,
      conversationId: press.conversationId,
      channelMessageId: press.channelMessageId,
      text: letsGoLabel,
      sentAt,
    });
  });
});

const answerOpened = Effect.fnUntraced(function* answerOpened(
  { code, conversationId }: InviteOpened,
  env: Env,
  { isOwner, startedAt }: { isOwner: boolean; startedAt: number }
) {
  if (isOwner) {
    yield* sendFixedText(env, { conversationId, text: alreadyOwnerText });
    return;
  }
  const directory = yield* Directory;
  const invite = yield* directory.findUsableInvite(
    yield* sha256Hex(code),
    DateTime.formatIso(yield* DateTime.now)
  );
  if (Option.isNone(invite)) {
    yield* recordRefusal("unknown_sender", undefined, startedAt);
    yield* sendFixedText(env, { conversationId, text: inviteRefusedText });
    return;
  }
  yield* sendFixedText(env, {
    conversationId,
    text: inviteWelcomeText(invite.value.inviterName),
    keyboard: [[{ text: letsGoLabel, callback_data: joinCallbackData(code) }]],
  });
});

const answerJoinPressed = Effect.fnUntraced(function* answerJoinPressed(
  press: InviteJoinPressed,
  env: Env,
  startedAt: number
) {
  const { code, conversationId, pressId, senderId } = press;
  const codeHash = yield* sha256Hex(code);
  const directory = yield* Directory;
  const join = yield* directory.joinWithInvite({
    codeHash,
    channelIdentity: telegramIdentity(senderId),
    now: DateTime.formatIso(yield* DateTime.now),
  });
  if (join._tag === "Joined") {
    yield* startOnboarding(env, join.ownerId, { codeHash, press });
  } else if (join._tag === "AlreadyOwner") {
    yield* sendFixedText(env, { conversationId, text: alreadyOwnerText });
  } else {
    yield* recordRefusal("unknown_sender", undefined, startedAt);
    yield* sendFixedText(env, { conversationId, text: inviteRefusedText });
  }
  yield* answerPress(telegramConfigOf(env))({ pressId });
});

export const answerInvite = Effect.fnUntraced(function* answerInvite(
  update: InviteUpdate,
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
    : answerJoinPressed(update, env, startedAt);
});
