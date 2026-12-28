import { Data, Effect, Schema } from "effect";

export const ownerLinkKinds = ["invite", "claim"] as const;

export type OwnerLinkKind = (typeof ownerLinkKinds)[number];

export interface OwnerLink {
  readonly kind: OwnerLinkKind;
  readonly code: string;
}

const claimStartPattern = /^\/start claim_(?<code>[A-Za-z0-9_-]{43})$/u;

const inviteStartPattern = /^\/start (?<code>[A-Za-z0-9_-]{1,64})$/u;

const pressPattern = /^(?<action>join|claim):(?<code>[A-Za-z0-9_-]{1,59})$/u;

export const ownerLinkOfStart = (text: string): OwnerLink | undefined => {
  const claimCode = claimStartPattern.exec(text)?.groups?.["code"];
  if (claimCode !== undefined) {
    return { kind: "claim", code: claimCode };
  }
  const inviteCode = inviteStartPattern.exec(text)?.groups?.["code"];
  return inviteCode === undefined
    ? undefined
    : { kind: "invite", code: inviteCode };
};

export const ownerLinkOfPress = (data: string): OwnerLink | undefined => {
  const { action, code } = pressPattern.exec(data)?.groups ?? {};
  return code === undefined
    ? undefined
    : { kind: action === "claim" ? "claim" : "invite", code };
};

export const ownerLinkCallbackData = ({ kind, code }: OwnerLink) =>
  `${kind === "claim" ? "claim" : "join"}:${code}`;

export const ownerLinkUrlOf = (
  botUsername: string,
  { kind, code }: OwnerLink
) =>
  `https://t.me/${botUsername}?start=${kind === "claim" ? "claim_" : ""}${code}`;

const BotSchema = Schema.Struct({
  ok: Schema.Literal(true),
  result: Schema.Struct({ username: Schema.String }),
});

export class TelegramBotUnknown extends Data.TaggedError("TelegramBotUnknown")<{
  readonly cause: unknown;
}> {}

export const telegramBotUsername = ({
  apiUrl,
  botToken,
}: {
  readonly apiUrl: string;
  readonly botToken: string;
}) =>
  Effect.tryPromise(async () => {
    const response = await fetch(`${apiUrl}/bot${botToken}/getMe`);
    return await response.json<unknown>();
  }).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(BotSchema)),
    Effect.map(({ result }) => result.username),
    Effect.mapError((cause) => new TelegramBotUnknown({ cause }))
  );
