import { writeFileSync } from "node:fs";

import {
  PairedDeviceSchema,
  pairingTargetOfLink,
  pairPath,
} from "@repo/contracts/pairing";
import { Clock, Data, Effect, Layer, Option, Schema } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";

import { pairingEdgePath } from "../src/pairing/pairing-edge-path.ts";
import type { FakeTelegramMessage } from "./local-fakes.ts";
import { signedTelegramLogin } from "./mcp-flow/telegram-login-signature.ts";

const localEdgePublicUrl = "https://edge.control.invalid";

export const edgePublicUrlVarsWhen = (
  ...needs: readonly (boolean | object | undefined)[]
) => (needs.some(Boolean) ? { EDGE_PUBLIC_URL: localEdgePublicUrl } : {});

export class PairPhoneFailed extends Data.TaggedError("PairPhoneFailed")<{
  readonly step: string;
  readonly detail: string;
}> {
  override get message() {
    return `Pair phone failed at ${this.step}: ${this.detail}`;
  }
}

const noRedirectHttpClient = FetchHttpClient.layer.pipe(
  Layer.provide(
    Layer.succeed(FetchHttpClient.RequestInit, { redirect: "manual" })
  )
);

const openInBillyPattern =
  /<a href="(?<link>billy:\/\/pair\?[^"]+)">Open in Billy<\/a>/u;

const titlePattern = /<h1>(?<title>[^<]*)<\/h1>/u;

const formActionPattern = /<form method="post" action="(?<action>[^"]+)">/u;

const hiddenInputPattern =
  /<input type="hidden" name="(?<name>[^"]*)" value="(?<value>[^"]*)">/gu;

const unescapeHtml = (text: string) =>
  text
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");

const formFieldsOf = (body: string): readonly (readonly [string, string])[] =>
  [...body.matchAll(hiddenInputPattern)].map((match) => [
    unescapeHtml(match.groups?.["name"] ?? ""),
    unescapeHtml(match.groups?.["value"] ?? ""),
  ]);

interface EdgeAnswer {
  readonly status: number;
  readonly title: string;
  readonly body: string;
}

const answerOf = Effect.fnUntraced(function* answerOf(
  request: HttpClientRequest.HttpClientRequest
) {
  const client = yield* HttpClient.HttpClient;
  const response = yield* client.execute(request);
  const body = yield* response.text;
  return {
    status: response.status,
    title: titlePattern.exec(body)?.groups?.["title"] ?? "",
    body,
  } satisfies EdgeAnswer;
});

const expectStatus = (step: string, answer: EdgeAnswer, status: number) =>
  answer.status === status
    ? Effect.void
    : Effect.fail(
        new PairPhoneFailed({
          step,
          detail: `expected ${status}, got ${answer.status} "${answer.title}" ${answer.body.slice(0, 200)}`,
        })
      );

const loginButtonOf = (sent: readonly FakeTelegramMessage[]) =>
  sent
    .flatMap((message) =>
      (message.buttons ?? []).map((button) => ({ message, button }))
    )
    .find(({ button }) =>
      button.login_url?.url.startsWith(
        `${localEdgePublicUrl}${pairingEdgePath}`
      )
    );

const pairRequest = (workerUrl: URL, code: string) =>
  HttpClientRequest.post(new URL(pairPath, workerUrl)).pipe(
    HttpClientRequest.bodyJsonUnsafe({ code, deviceName: "Control CLI" })
  );

const signedLoginNow = Effect.fnUntraced(function* signedLoginNow(
  telegramUserId: number,
  botToken: string
) {
  const nowSeconds = Math.floor((yield* Clock.currentTimeMillis) / 1000);
  return signedTelegramLogin(
    {
      id: String(telegramUserId),
      first_name: "Owner",
      auth_date: String(nowSeconds),
    },
    botToken
  );
});

const decodeFormAction = Schema.decodeUnknownEffect(
  Schema.Literal(pairingEdgePath)
);

const formPostOf = (body: string, workerUrl: URL) => {
  const action = formActionPattern.exec(body)?.groups?.["action"];
  return decodeFormAction(action).pipe(
    Effect.mapError(
      () =>
        new PairPhoneFailed({
          step: `GET ${pairingEdgePath}`,
          detail: `the form posts to ${action ?? "nothing"}, not ${pairingEdgePath}`,
        })
    ),
    Effect.map((path) =>
      HttpClientRequest.post(new URL(path, workerUrl)).pipe(
        HttpClientRequest.bodyUrlParams(formFieldsOf(body))
      )
    )
  );
};

interface PairPhoneOptions {
  readonly workerUrl: URL;
  readonly botToken: string;
  readonly telegramUserId: number;
  readonly sentMessages: () => readonly FakeTelegramMessage[];
  readonly pagePath: string | undefined;
}

const pairPhoneLines = Effect.fnUntraced(function* pairPhoneLines({
  workerUrl,
  botToken,
  telegramUserId,
  sentMessages,
  pagePath,
}: PairPhoneOptions) {
  const found = loginButtonOf(sentMessages());
  if (found === undefined) {
    return yield* new PairPhoneFailed({
      step: "the button",
      detail: "no Connect your phone login_url button was sent",
    });
  }
  const { message, button } = found;
  const lines = [
    `Telegram sendMessage to chat ${message.chatId}: "${message.text}" with a login_url button "${button.text}" to ${button.login_url?.url}`,
  ];
  const buttonUrl = new URL(button.login_url?.url ?? localEdgePublicUrl);
  const pageUrl = new URL(buttonUrl.pathname, workerUrl);
  const login = yield* signedLoginNow(telegramUserId, botToken);
  const shown = yield* answerOf(
    HttpClientRequest.get(new URL(`${pageUrl}?${login}`))
  );
  yield* expectStatus(`GET ${pairingEdgePath}`, shown, 200);
  lines.push(`GET ${pairingEdgePath}: ${shown.status} "${shown.title}"`);
  const postForm = yield* formPostOf(shown.body, workerUrl);
  const made = yield* answerOf(postForm);
  yield* expectStatus(`POST ${pairingEdgePath}`, made, 200);
  const link = unescapeHtml(
    openInBillyPattern.exec(made.body)?.groups?.["link"] ?? ""
  );
  const target = pairingTargetOfLink(link);
  if (Option.isNone(target) || !made.body.includes("<svg")) {
    return yield* new PairPhoneFailed({
      step: `POST ${pairingEdgePath}`,
      detail: "the page has no QR code or no pairing link",
    });
  }
  lines.push(
    `POST ${pairingEdgePath} with the form of the page: ${made.status} "${made.title}", QR code shown, Open in Billy link ${link}`
  );
  if (pagePath !== undefined) {
    writeFileSync(pagePath, made.body);
    lines.push(`Wrote the pairing code page to ${pagePath}`);
  }
  const again = yield* answerOf(postForm);
  yield* expectStatus(`a second POST ${pairingEdgePath}`, again, 403);
  lines.push(
    `POST ${pairingEdgePath} again with the same login: ${again.status} "${again.title}"`
  );
  const paired = yield* answerOf(pairRequest(workerUrl, target.value.code));
  yield* expectStatus(`POST ${pairPath}`, paired, 201);
  const device = Schema.decodeUnknownSync(
    Schema.fromJsonString(PairedDeviceSchema)
  )(paired.body);
  lines.push(
    `POST ${pairPath} with the code: ${paired.status}, Device ${device.deviceId}`
  );
  const reused = yield* answerOf(pairRequest(workerUrl, target.value.code));
  yield* expectStatus(`a second POST ${pairPath}`, reused, 401);
  lines.push(
    `POST ${pairPath} with the same code again: ${reused.status} ${reused.body}`
  );
  return lines;
}, Effect.provide(noRedirectHttpClient));

export const pairPhoneLinesWhen = (
  pairPhone: boolean,
  options: PairPhoneOptions
) =>
  pairPhone ? pairPhoneLines(options) : Effect.succeed<readonly string[]>([]);
