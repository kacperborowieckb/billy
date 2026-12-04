import { writeFileSync } from "node:fs";

import {
  PairedDeviceSchema,
  pairingTargetOfLink,
  pairPath,
} from "@repo/contracts/pairing";
import { Clock, Effect, Option, Schema } from "effect";

import { pairingEdgePath } from "../src/pairing/pairing-edge-path.ts";
import type { FakeTelegramMessage } from "./local-fakes.ts";
import { signedTelegramLogin } from "./mcp-flow/telegram-login-signature.ts";

const pairPhoneEdgePublicUrl = "https://edge.control.invalid";

export const pairPhoneVars = (pairPhone: boolean) =>
  pairPhone ? { EDGE_PUBLIC_URL: pairPhoneEdgePublicUrl } : {};

const openInBillyPattern =
  /<a href="(?<link>billy:\/\/pair\?[^"]+)">Open in Billy<\/a>/u;

const titlePattern = /<h1>(?<title>[^<]*)<\/h1>/u;

const pageRequest = (url: URL, init?: RequestInit) =>
  Effect.promise(async () => {
    const response = await fetch(url, { ...init, redirect: "manual" });
    const body = await response.text();
    return {
      status: response.status,
      title: titlePattern.exec(body)?.groups?.["title"] ?? "",
      body,
    };
  });

const loginButtonOf = (sent: readonly FakeTelegramMessage[]) =>
  sent
    .flatMap((message) =>
      (message.buttons ?? []).map((button) => ({ message, button }))
    )
    .find(({ button }) =>
      button.login_url?.url.startsWith(
        `${pairPhoneEdgePublicUrl}${pairingEdgePath}`
      )
    );

const pairRequest = (workerUrl: URL, code: string) =>
  Effect.promise(async () => {
    const response = await fetch(new URL(pairPath, workerUrl), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, deviceName: "Control CLI" }),
    });
    return { status: response.status, body: await response.json() };
  });

export const pairPhoneLines = Effect.fnUntraced(function* pairPhoneLines({
  workerUrl,
  botToken,
  telegramUserId,
  sentMessages,
  pagePath,
}: {
  readonly workerUrl: URL;
  readonly botToken: string;
  readonly telegramUserId: number;
  readonly sentMessages: () => readonly FakeTelegramMessage[];
  readonly pagePath: string | undefined;
}) {
  const found = loginButtonOf(sentMessages());
  if (found === undefined) {
    return ["Pair phone: no Connect your phone button was sent"];
  }
  const { message, button } = found;
  const lines = [
    `Telegram sendMessage to chat ${message.chatId}: "${message.text}" with a login_url button "${button.text}" to ${button.login_url?.url}`,
  ];
  const buttonUrl = new URL(button.login_url?.url ?? pairPhoneEdgePublicUrl);
  const pageUrl = new URL(
    `${buttonUrl.pathname}${buttonUrl.search}`,
    workerUrl
  );
  const nowSeconds = Math.floor((yield* Clock.currentTimeMillis) / 1000);
  const login = signedTelegramLogin(
    {
      id: String(telegramUserId),
      first_name: "Owner",
      auth_date: String(nowSeconds),
    },
    botToken
  );
  const shown = yield* pageRequest(new URL(`${pageUrl}?${login}`));
  lines.push(`GET ${pairingEdgePath}: ${shown.status} "${shown.title}"`);
  const post = () =>
    pageRequest(pageUrl, { method: "POST", body: new URLSearchParams(login) });
  const made = yield* post();
  const link = (
    openInBillyPattern.exec(made.body)?.groups?.["link"] ?? ""
  ).replaceAll("&amp;", "&");
  lines.push(
    `POST ${pairingEdgePath}: ${made.status} "${made.title}", QR code ${made.body.includes("<svg") ? "shown" : "missing"}, Open in Billy link ${link === "" ? "missing" : link}`
  );
  if (pagePath !== undefined) {
    writeFileSync(pagePath, made.body);
    lines.push(`Wrote the pairing code page to ${pagePath}`);
  }
  const again = yield* post();
  lines.push(
    `POST ${pairingEdgePath} again with the same login: ${again.status} "${again.title}"`
  );
  const target = pairingTargetOfLink(link);
  if (Option.isNone(target)) {
    return [...lines, "Pair phone: the page has no pairing link"];
  }
  const paired = yield* pairRequest(workerUrl, target.value.code);
  const device = Schema.decodeUnknownOption(PairedDeviceSchema)(paired.body);
  lines.push(
    `POST ${pairPath} with the code: ${paired.status}${Option.isSome(device) ? `, Device ${device.value.deviceId}` : ""}`
  );
  const reused = yield* pairRequest(workerUrl, target.value.code);
  lines.push(
    `POST ${pairPath} with the same code again: ${reused.status} ${JSON.stringify(reused.body)}`
  );
  return lines;
});

export const pairPhoneLinesWhen = (
  pairPhone: boolean,
  options: Parameters<typeof pairPhoneLines>[0]
) =>
  pairPhone ? pairPhoneLines(options) : Effect.succeed<readonly string[]>([]);
