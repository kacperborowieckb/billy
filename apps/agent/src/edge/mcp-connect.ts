import { Effect, Option } from "effect";

import { maxApiKeyCharacters } from "../mcp/mcp-api-key-connector.ts";
import { failureReasonOf, mcpFailureLog } from "../mcp/mcp-failure.ts";
import type {
  McpApiKeyOutcome,
  McpConsentOutcome,
} from "../mcp/mcp-hub-contract.ts";
import { followConnectionTimeZone } from "./connection-time-zone.ts";
import { ownerProofOf } from "./owner-proof.ts";
import type { OwnerProof } from "./owner-proof.ts";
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
import { loginParamsOf } from "./telegram-login.ts";

const apiKeyField = "api_key";

export const mcpConnectPath = "/mcp/connect";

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

const submissionOf = (request: Request) =>
  loginParamsOf(request).pipe(
    Effect.map((params) => {
      if (request.method !== "POST") {
        return { params, apiKey: undefined };
      }
      const apiKey = params.get(apiKeyField) ?? undefined;
      params.delete(apiKeyField);
      return { params, apiKey };
    })
  );

const proofOfOwner = Effect.fnUntraced(function* proofOfOwner(
  params: URLSearchParams,
  env: Env
) {
  const proof = yield* ownerProofOf(params, mcpConnectPath, env);
  return proof.pipe(
    Option.filter(
      ({ ownerId }) =>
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

const connectForm = (
  params: URLSearchParams,
  proof: OwnerProof,
  fields: string
) => {
  const hidden = [
    ...proof.formFields,
    ["c", params.get("c") ?? ""],
    ["r", params.get("r") ?? ""],
  ]
    .map(
      ([name, value]) =>
        `<input type="hidden" name="${escapeHtml(name ?? "")}" value="${escapeHtml(value ?? "")}">`
    )
    .join("");
  return `<form method="post" action="${mcpConnectPath}">${hidden}${fields}</form>`;
};

const consentPage = (
  params: URLSearchParams,
  proof: OwnerProof,
  consent: Extract<McpConsentOutcome, { outcome: "ready_to_consent" }>
) =>
  page(
    200,
    `Connect ${consent.serverName}`,
    `<p>Billy will connect to <strong>${escapeHtml(consent.serverName)}</strong>.</p><ul><li>Sign-in happens at: ${escapeHtml(consent.authorizationServer)}</li><li>Client mode: ${escapeHtml(consent.clientMode)}</li></ul>${connectForm(params, proof, '<button type="submit">Continue</button>')}`
  );

const apiKeyPage = (
  params: URLSearchParams,
  proof: OwnerProof,
  consent: Extract<McpConsentOutcome, { outcome: "ready_for_api_key" }>
) =>
  page(
    200,
    `Connect ${consent.serverName}`,
    `<p>Billy will connect to <strong>${escapeHtml(consent.serverName)}</strong> with your API key.</p><ul><li>Billy sends the key only to: ${escapeHtml(consent.serverOrigin)}</li><li>Billy stores the key encrypted. Never send it in the chat.</li></ul>${connectForm(params, proof, `<p><label>API key <input type="password" name="${apiKeyField}" required maxlength="${maxApiKeyCharacters}" autocomplete="off" autocapitalize="off" spellcheck="false"></label></p><button type="submit">Connect</button>`)}`
  );

const consentPageFor = (
  params: URLSearchParams,
  proof: OwnerProof,
  consent: McpConsentOutcome
) => {
  switch (consent.outcome) {
    case "ready_to_consent": {
      return consentPage(params, proof, consent);
    }
    case "ready_for_api_key": {
      return apiKeyPage(params, proof, consent);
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
  const proof = yield* proofOfOwner(params, env);
  if (Option.isNone(proof)) {
    return connectRefusedPage();
  }
  const hub = env.MCP_HUB.getByName(proof.value.ownerId);
  const oauthRequest = {
    ...oauthRequestOf(request, params.get("c") ?? ""),
    proofId: proof.value.proofId,
  };
  if (request.method === "GET") {
    yield* followConnectionTimeZone(request, env, proof.value.ownerId);
    const consent = yield* askHub(
      async () => await hub.describeConsent(oauthRequest)
    );
    return Option.isNone(consent)
      ? notAvailablePage()
      : consentPageFor(params, proof.value, consent.value);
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
