import {
  InstanceUrlSchema,
  pairingCodeLifetimeMinutes,
  pairingLinkOf,
} from "@repo/contracts/pairing";
import type { PairingCode, PairingTarget } from "@repo/contracts/pairing";
import { Clock, DateTime, Duration, Effect, Option, Schema } from "effect";
import { renderSVG } from "uqr";

import { telegramIdentity } from "../channels/telegram/telegram-identity.ts";
import { Directory } from "../directory/directory.ts";
import type { OwnerId } from "../owner-id.ts";
import { pairingEdgePath } from "../pairing/pairing-edge-path.ts";
import { sha256Hex } from "../sha256-hex.ts";
import { clientAddressOf, isOverLimit } from "./client-limits.ts";
import { newPairingCode } from "./device-credentials.ts";
import { escapeHtml, page } from "./pages.ts";
import { recordRefusal } from "./refusal-metric.ts";
import {
  loginFieldsOf,
  loginParamsOf,
  verifyTelegramLogin,
} from "./telegram-login.ts";

const usedProofLifetimeMinutes = 12;

const qrQuietZoneModules = 4;

const pairingRefusedPage = () =>
  page(
    403,
    "This link did not work",
    "<p>Open the Connect your phone button in your chat with Billy again. If it still fails, ask Billy to connect your phone once more.</p>"
  );

const tooManyAttemptsPage = () =>
  page(
    429,
    "Too many attempts",
    "<p>Wait one minute, then open the Connect your phone button again.</p>"
  );

const notAvailablePage = () =>
  page(
    502,
    "Not available",
    "<p>Billy could not make a pairing code. Try again later.</p>"
  );

const showCodeForm = (params: URLSearchParams) => {
  const hidden = [...loginFieldsOf(params), ["hash", params.get("hash") ?? ""]]
    .map(
      ([name, value]) =>
        `<input type="hidden" name="${escapeHtml(name ?? "")}" value="${escapeHtml(value ?? "")}">`
    )
    .join("");
  return `<form method="post" action="${pairingEdgePath}">${hidden}<button type="submit">Show the pairing code</button></form>`;
};

const confirmPage = (params: URLSearchParams) =>
  page(
    200,
    "Connect your phone",
    `<p>Billy makes a one-time pairing code for the Billy app on your iPhone. The code works once, for ${pairingCodeLifetimeMinutes} minutes.</p><p>Show the code only to yourself. A person with the code can read and send your messages to Billy.</p>${showCodeForm(params)}`
  );

const pairingCodePage = (target: PairingTarget) => {
  const link = pairingLinkOf(target);
  const qrCode = renderSVG(link, { border: qrQuietZoneModules });
  return page(
    200,
    "Connect your phone",
    `<p>On a computer: open the Billy app on your iPhone and scan this QR code at Connect to Billy.</p><div role="img" aria-label="QR code of the pairing link" style="max-width:18rem">${qrCode}</div><p>On the iPhone with the app: <a href="${escapeHtml(link)}">Open in Billy</a></p><p>The code works once, for ${pairingCodeLifetimeMinutes} minutes. To get a new code, ask Billy to connect your phone again.</p>`
  );
};

const instanceUrlOf = (request: Request) =>
  Schema.decodeUnknownOption(InstanceUrlSchema)(new URL(request.url).origin);

const ownerOfLogin = Effect.fnUntraced(function* ownerOfLogin(
  params: URLSearchParams,
  env: Env
) {
  const login = yield* verifyTelegramLogin(params, env.TELEGRAM_BOT_TOKEN);
  if (login._tag === "Refused") {
    return Option.none<OwnerId>();
  }
  const directory = yield* Directory;
  const owner = yield* directory.findOwnerOnPrimary(
    telegramIdentity(login.telegramUserId)
  );
  return owner.pipe(
    Option.filter(({ status }) => status === "active"),
    Option.map(({ ownerId }) => ownerId)
  );
});

const minutesFrom = (now: DateTime.Utc, minutes: number) =>
  DateTime.formatIso(DateTime.addDuration(now, Duration.minutes(minutes)));

const addCodeForProof = Effect.fnUntraced(function* addCodeForProof(
  ownerId: OwnerId,
  proof: string
) {
  const code: PairingCode = yield* newPairingCode;
  const now = yield* DateTime.now;
  const expiresAt = minutesFrom(now, pairingCodeLifetimeMinutes);
  const directory = yield* Directory;
  const added = yield* directory.addPairingCodeForProof({
    ownerId,
    codeHash: yield* sha256Hex(code),
    now: DateTime.formatIso(now),
    expiresAt,
    proofHash: yield* sha256Hex(proof.toLowerCase()),
    proofExpiresAt: minutesFrom(now, usedProofLifetimeMinutes),
  });
  return added ? Option.some(code) : Option.none();
});

export const handlePhonePairing = Effect.fnUntraced(
  function* handlePhonePairing(request: Request, env: Env) {
    const startedAt = yield* Clock.currentTimeMillis;
    const limiter = env.PAIRING_RATE_LIMIT;
    const isPost = request.method === "POST";
    if (
      isPost &&
      (yield* isOverLimit(
        limiter,
        `connect-ip:${clientAddressOf(request)}`,
        startedAt
      ))
    ) {
      return tooManyAttemptsPage();
    }
    const params = yield* loginParamsOf(request);
    const ownerId = yield* ownerOfLogin(params, env);
    if (Option.isNone(ownerId)) {
      yield* recordRefusal("owner_proof_refused", undefined, startedAt);
      return pairingRefusedPage();
    }
    if (!isPost) {
      return confirmPage(params);
    }
    if (
      yield* isOverLimit(limiter, `connect-owner:${ownerId.value}`, startedAt)
    ) {
      return tooManyAttemptsPage();
    }
    const instanceUrl = instanceUrlOf(request);
    if (Option.isNone(instanceUrl)) {
      return notAvailablePage();
    }
    const added = yield* addCodeForProof(
      ownerId.value,
      params.get("hash") ?? ""
    );
    if (Option.isNone(added)) {
      yield* recordRefusal("owner_proof_refused", ownerId.value, startedAt);
      return pairingRefusedPage();
    }
    return pairingCodePage({
      instanceUrl: instanceUrl.value,
      code: added.value,
    });
  }
);
