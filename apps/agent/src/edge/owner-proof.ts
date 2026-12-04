import { ownerProofTokenField } from "@repo/contracts/owner-proof";
import { Effect, Option } from "effect";

import { telegramIdentity } from "../channels/telegram/telegram-identity.ts";
import { Directory } from "../directory/directory.ts";
import type { OwnerId } from "../owner-id.ts";
import { checkOwnerProofToken } from "./owner-proof-token.ts";
import { loginFieldsOf, verifyTelegramLogin } from "./telegram-login.ts";

export interface OwnerProof {
  readonly ownerId: OwnerId;
  readonly proofId: string;
  readonly formFields: readonly (readonly [string, string])[];
}

const telegramLoginFields = ["hash", "id", "auth_date"] as const;

const appTokenProofPrefix = "app-token:";

const activeOwnerId = (
  owner: Option.Option<{
    readonly ownerId: OwnerId;
    readonly status: string;
  }>
) =>
  owner.pipe(
    Option.filter(({ status }) => status === "active"),
    Option.map(({ ownerId }) => ownerId)
  );

const ownerOfAppToken = Effect.fnUntraced(function* ownerOfAppToken(
  params: URLSearchParams,
  pagePath: string,
  env: Env
) {
  const tokens = params.getAll(ownerProofTokenField);
  const [token] = tokens;
  if (
    token === undefined ||
    tokens.length !== 1 ||
    telegramLoginFields.some((name) => params.has(name))
  ) {
    return Option.none<OwnerProof>();
  }
  const checked = yield* checkOwnerProofToken(
    env.OWNER_PROOF_TOKEN_KEY,
    token,
    pagePath
  ).pipe(
    Effect.catchTag("OwnerProofKeyInvalid", (error) =>
      Effect.as(
        Effect.logError("The Owner proof token key is not valid", error.reason),
        undefined
      )
    )
  );
  if (checked?._tag !== "Valid") {
    return Option.none<OwnerProof>();
  }
  const directory = yield* Directory;
  const device = yield* directory.findDevice(checked.deviceId);
  return activeOwnerId(device).pipe(
    Option.map((ownerId): OwnerProof => ({
      ownerId,
      proofId: `${appTokenProofPrefix}${checked.nonce}`,
      formFields: [[ownerProofTokenField, token]],
    }))
  );
});

const ownerOfTelegramLogin = Effect.fnUntraced(function* ownerOfTelegramLogin(
  params: URLSearchParams,
  env: Env
) {
  const login = yield* verifyTelegramLogin(params, env.TELEGRAM_BOT_TOKEN);
  if (login._tag === "Refused") {
    return Option.none<OwnerProof>();
  }
  const directory = yield* Directory;
  const owner = yield* directory.findOwnerOnPrimary(
    telegramIdentity(login.telegramUserId)
  );
  const hash = params.get("hash") ?? "";
  return activeOwnerId(owner).pipe(
    Option.map((ownerId): OwnerProof => ({
      ownerId,
      proofId: hash.toLowerCase(),
      formFields: [...loginFieldsOf(params), ["hash", hash]],
    }))
  );
});

export const ownerProofOf = (
  params: URLSearchParams,
  pagePath: string,
  env: Env
) =>
  params.has(ownerProofTokenField)
    ? ownerOfAppToken(params, pagePath, env)
    : ownerOfTelegramLogin(params, env);
