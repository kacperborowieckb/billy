import { Clock, Effect, Option } from "effect";

import { telegramChannelName } from "../channels/telegram/telegram-channel.ts";
import { telegramIdentity } from "../channels/telegram/telegram-identity.ts";
import {
  approvalPressFrom,
  detailsPressFrom,
  lineSelectionPressFrom,
  textMessageFrom,
  undoPressFrom,
} from "../channels/telegram/update.ts";
import type {
  TelegramDetailsPress,
  TelegramLineSelectionPress,
} from "../channels/telegram/update.ts";
import { Directory } from "../directory/directory.ts";
import type { Event } from "../event.ts";
import { personalAgentFor } from "../personal-agent/personal-agent.ts";
import { recordRefusal } from "./refusal-metric.ts";
import { matchesSecret } from "./secret.ts";

const telegramSecretHeader = "X-Telegram-Bot-Api-Secret-Token";

const accepted = () => new Response(null, { status: 200 });

type TelegramInput =
  | { readonly _tag: "Event"; readonly event: Event }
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
