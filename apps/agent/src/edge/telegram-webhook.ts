import { Clock, Effect, Option } from "effect";

import { ownerLinkUpdateFrom } from "../channels/telegram/owner-link-update.ts";
import { telegramChannelName } from "../channels/telegram/telegram-channel.ts";
import { downloadedTelegramFile } from "../channels/telegram/telegram-file.ts";
import { telegramIdentity } from "../channels/telegram/telegram-identity.ts";
import {
  approvalPressFrom,
  detailsPressFrom,
  fileMessageFrom,
  lineSelectionPressFrom,
  textMessageFrom,
  undoPressFrom,
} from "../channels/telegram/update.ts";
import type {
  TelegramAttachment,
  TelegramDetailsPress,
  TelegramLineSelectionPress,
} from "../channels/telegram/update.ts";
import { Directory } from "../directory/directory.ts";
import type { Event, OwnerMessage } from "../event.ts";
import { personalAgentFor } from "../personal-agent/personal-agent.ts";
import { recordRefusal } from "./refusal-metric.ts";
import { matchesSecret } from "./secret.ts";
import { answerOwnerLink } from "./telegram-owner-link.ts";

const telegramSecretHeader = "X-Telegram-Bot-Api-Secret-Token";

const accepted = () => new Response(null, { status: 200 });

type TelegramInput =
  | { readonly _tag: "Event"; readonly event: Event }
  | {
      readonly _tag: "FileMessage";
      readonly message: OwnerMessage;
      readonly attachment: TelegramAttachment;
    }
  | { readonly _tag: "Details"; readonly press: TelegramDetailsPress }
  | {
      readonly _tag: "LineSelection";
      readonly press: TelegramLineSelectionPress;
    };

interface TelegramEvent {
  readonly senderId: number;
  readonly input: TelegramInput;
}

const telegramEventFrom = (body: unknown): Option.Option<TelegramEvent> =>
  textMessageFrom(body).pipe(
    Option.map(({ senderId, message }): TelegramEvent => ({
      senderId,
      input: { _tag: "Event", event: message },
    })),
    Option.orElse(() =>
      fileMessageFrom(body).pipe(
        Option.map(({ senderId, message, attachment }): TelegramEvent => ({
          senderId,
          input: { _tag: "FileMessage", message, attachment },
        }))
      )
    ),
    Option.orElse(() =>
      approvalPressFrom(body).pipe(
        Option.map(({ senderId, answered }): TelegramEvent => ({
          senderId,
          input: { _tag: "Event", event: answered },
        }))
      )
    ),
    Option.orElse(() =>
      undoPressFrom(body).pipe(
        Option.map(({ senderId, pressed }): TelegramEvent => ({
          senderId,
          input: { _tag: "Event", event: pressed },
        }))
      )
    ),
    Option.orElse(() =>
      detailsPressFrom(body).pipe(
        Option.map((press): TelegramEvent => ({
          senderId: press.senderId,
          input: { _tag: "Details", press },
        }))
      )
    ),
    Option.orElse(() =>
      lineSelectionPressFrom(body).pipe(
        Option.map((press): TelegramEvent => ({
          senderId: press.senderId,
          input: { _tag: "LineSelection", press },
        }))
      )
    )
  );

const readJson = (request: Request) =>
  Effect.tryPromise(() => request.json<unknown>()).pipe(Effect.option);

export const handleTelegramUpdate = (request: Request, env: Env) =>
  Effect.gen(function* handleTelegramUpdateEffect() {
    const startedAt = yield* Clock.currentTimeMillis;
    if (
      !matchesSecret(
        request.headers.get(telegramSecretHeader),
        env.TELEGRAM_WEBHOOK_SECRET
      )
    ) {
      yield* recordRefusal("bad_secret_token", undefined, startedAt);
      return new Response(null, { status: 401 });
    }
    const body = yield* readJson(request);
    const linkUpdate = body.pipe(Option.flatMap(ownerLinkUpdateFrom));
    if (Option.isSome(linkUpdate)) {
      yield* answerOwnerLink(linkUpdate.value, env, startedAt);
      return accepted();
    }
    const telegramEvent = body.pipe(Option.flatMap(telegramEventFrom));
    if (Option.isNone(telegramEvent)) {
      return accepted();
    }
    const directory = yield* Directory;
    const owner = yield* directory.findOwner(
      telegramIdentity(telegramEvent.value.senderId)
    );
    if (Option.isNone(owner)) {
      yield* recordRefusal("unknown_sender", undefined, startedAt);
      return accepted();
    }
    if (owner.value.status !== "active") {
      yield* recordRefusal("owner_not_active", owner.value.ownerId, startedAt);
      return accepted();
    }
    const personalAgent = yield* Effect.tryPromise(() =>
      personalAgentFor(env.PERSONAL_AGENT, owner.value.ownerId)
    );
    const { input } = telegramEvent.value;
    if (input._tag === "FileMessage") {
      const file = yield* downloadedTelegramFile(
        { apiUrl: env.TELEGRAM_API_URL, botToken: env.TELEGRAM_BOT_TOKEN },
        input.attachment
      );
      yield* Effect.tryPromise(() =>
        personalAgent.receive(input.message, file)
      );
      return accepted();
    }
    yield* Effect.tryPromise(async () => {
      if (input._tag === "Event") {
        await personalAgent.receive(input.event);
        return;
      }
      if (input._tag === "LineSelection") {
        const { senderId: _sender, ...press } = input.press;
        await personalAgent.showLineSelection({
          channel: telegramChannelName,
          ...press,
        });
        return;
      }
      await personalAgent.showApprovalDetails({
        channel: telegramChannelName,
        pressId: input.press.pressId,
        conversationId: input.press.conversationId,
        pendingApprovalId: input.press.pendingApprovalId,
      });
    });
    return accepted();
  });
