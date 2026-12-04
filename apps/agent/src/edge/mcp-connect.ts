import { Effect, Option } from "effect";

import { telegramIdentity } from "../channels/telegram/telegram-identity.ts";
import { Directory } from "../directory/directory.ts";
import { maxApiKeyCharacters } from "../mcp/mcp-api-key-connector.ts";
import { failureReasonOf, mcpFailureLog } from "../mcp/mcp-failure.ts";
import type {
  McpApiKeyOutcome,
  McpConsentOutcome,
} from "../mcp/mcp-hub-contract.ts";
import type { OwnerId } from "../owner-id.ts";
import {
  alreadyConnectedPage,
  apiKeyFailedPage,
  connectedPage,
  connectRefusedPage,
  continuePage,
  escapeHtml,
  invalidApiKeyPage,
  notAvailablePage,
  page,
  unknownServicePage,
} from "./pages.ts";
import { loginFieldsOf, verifyTelegramLogin } from "./telegram-login.ts";

const apiKeyField = "api_key";

export const callbackPath = "/oauth/callback";
export const clientMetadataPath = "/oauth/client-metadata.json";

const oauthRequestOf = (request: Request, catalogId: string) => {
  const { origin, protocol } = new URL(request.url);
  return {
    catalogId,
    redirectUrl: `${origin}${callbackPath}`,
    clientMetadataUrl:
      protocol === "https:" ? `${origin}${clientMetadataPath}` : undefined,
  };
};

const paramsOf = (request: Request) =>
  request.method === "POST"
    ? Effect.tryPromise(() => request.formData()).pipe(
        Effect.map(
          (form) =>
            new URLSearchParams(
              [...form.entries()].flatMap(([name, value]) =>
                typeof value === "string" ? [[name, value]] : []
              )
            )
        ),
        Effect.orElseSucceed(() => new URLSearchParams())
      )
    : Effect.succeed(new URLSearchParams(new URL(request.url).search));

const submissionOf = (request: Request) =>
  paramsOf(request).pipe(
    Effect.map((params) => {
      if (request.method !== "POST") {
        return { params, apiKey: undefined };
      }
      const apiKey = params.get(apiKeyField) ?? undefined;
      params.delete(apiKeyField);
      return { params, apiKey };
    })
  );

const ownerOfLogin = Effect.fnUntraced(function* ownerOfLogin(
  params: URLSearchParams,
  env: Env
) {
  const login = yield* verifyTelegramLogin(params, env.TELEGRAM_BOT_TOKEN);
  if (login._tag === "Refused") {
    return Option.none<OwnerId>();
  }
  const directory = yield* Directory;
  const owner = yield* directory.findOwner(
    telegramIdentity(login.telegramUserId)
  );
  return owner.pipe(
    Option.filter(({ status }) => status === "active"),
    Option.map(({ ownerId }) => ownerId),
    Option.filter(
      (ownerId) =>
        env.MCP_HUB.idFromName(ownerId).toString() === params.get("r")
    )
  );
});

type RefusedOutcome =
  | "already_connected"
  | "unknown_catalog_entry"
  | "proof_used"
  | "unavailable";

const refusalPageFor = (outcome: RefusedOutcome) => {
  switch (outcome) {
    case "already_connected": {
      return alreadyConnectedPage();
    }
    case "unknown_catalog_entry": {
      return unknownServicePage();
    }
    case "proof_used": {
      return connectRefusedPage();
    }
    default: {
      return notAvailablePage();
    }
  }
};

const connectForm = (params: URLSearchParams, fields: string) => {
  const hidden = [
    ...loginFieldsOf(params),
    ["hash", params.get("hash") ?? ""],
    ["c", params.get("c") ?? ""],
    ["r", params.get("r") ?? ""],
  ]
    .map(
      ([name, value]) =>
        `<input type="hidden" name="${escapeHtml(name ?? "")}" value="${escapeHtml(value ?? "")}">`
    )
    .join("");
  return `<form method="post" action="/mcp/connect">${hidden}${fields}</form>`;
};

const consentPage = (
  params: URLSearchParams,
  consent: Extract<McpConsentOutcome, { outcome: "ready_to_consent" }>
) =>
  page(
    200,
    `Connect ${consent.serverName}`,
    `<p>Billy will connect to <strong>${escapeHtml(consent.serverName)}</strong>.</p><ul><li>Sign-in happens at: ${escapeHtml(consent.authorizationServer)}</li><li>Client mode: ${escapeHtml(consent.clientMode)}</li></ul>${connectForm(params, '<button type="submit">Continue</button>')}`
  );

const apiKeyPage = (
  params: URLSearchParams,
  consent: Extract<McpConsentOutcome, { outcome: "ready_for_api_key" }>
) =>
  page(
    200,
    `Connect ${consent.serverName}`,
    `<p>Billy will connect to <strong>${escapeHtml(consent.serverName)}</strong> with your API key.</p><ul><li>Billy sends the key only to: ${escapeHtml(consent.serverOrigin)}</li><li>Billy stores the key encrypted. Never send it in the chat.</li></ul>${connectForm(params, `<p><label>API key <input type="password" name="${apiKeyField}" required maxlength="${maxApiKeyCharacters}" autocomplete="off" autocapitalize="off" spellcheck="false"></label></p><button type="submit">Connect</button>`)}`
  );

const consentPageFor = (
  params: URLSearchParams,
  consent: McpConsentOutcome
) => {
  switch (consent.outcome) {
    case "ready_to_consent": {
      return consentPage(params, consent);
    }
    case "ready_for_api_key": {
      return apiKeyPage(params, consent);
    }
    default: {
      return refusalPageFor(consent.outcome);
    }
  }
};

const rejectedStartLog = (error: unknown) =>
  mcpFailureLog({
    phase: "start",
    reason: `rejected: ${failureReasonOf(error)}`,
  });

const apiKeyAnswerPage = (answer: McpApiKeyOutcome) => {
  switch (answer.outcome) {
    case "connected": {
      return connectedPage(answer.serverName);
    }
    case "failed": {
      return apiKeyFailedPage(answer.serverName);
    }
    case "invalid_api_key": {
      return invalidApiKeyPage();
    }
    default: {
      return refusalPageFor(answer.outcome);
    }
  }
};

const askHub = <Answer>(ask: () => Promise<Answer>) =>
  Effect.tryPromise(ask).pipe(Effect.tapError(rejectedStartLog), Effect.option);

export const handleMcpConnect = Effect.fnUntraced(function* handleMcpConnect(
  request: Request,
  env: Env
) {
  const { params, apiKey } = yield* submissionOf(request);
  const ownerId = yield* ownerOfLogin(params, env);
  if (Option.isNone(ownerId)) {
    return connectRefusedPage();
  }
  const hub = env.MCP_HUB.getByName(ownerId.value);
  const oauthRequest = {
    ...oauthRequestOf(request, params.get("c") ?? ""),
    proofId: (params.get("hash") ?? "").toLowerCase(),
  };
  if (request.method === "GET") {
    const consent = yield* askHub(
      async () => await hub.describeConsent(oauthRequest)
    );
    return Option.isNone(consent)
      ? notAvailablePage()
      : consentPageFor(params, consent.value);
  }
  if (apiKey !== undefined) {
    const { catalogId, proofId } = oauthRequest;
    const answered = yield* askHub(
      async () => await hub.connectWithApiKey({ catalogId, proofId, apiKey })
    );
    return Option.isNone(answered)
      ? notAvailablePage()
      : apiKeyAnswerPage(answered.value);
  }
  const started = yield* askHub(async () => await hub.startOAuth(oauthRequest));
  if (Option.isNone(started)) {
    return notAvailablePage();
  }
  return started.value.outcome === "started"
    ? continuePage(started.value.serverName, started.value.authorizationUrl)
    : refusalPageFor(started.value.outcome);
});

export const handleClientMetadata = (request: Request) =>
  Effect.sync(() => {
    const { origin, protocol } = new URL(request.url);
    if (protocol !== "https:") {
      return new Response("Not Found", { status: 404 });
    }
    return Response.json({
      client_id: `${origin}${clientMetadataPath}`,
      client_name: "Billy",
      redirect_uris: [`${origin}${callbackPath}`],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    });
  });
