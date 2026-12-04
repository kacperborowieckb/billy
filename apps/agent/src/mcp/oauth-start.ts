import { Option, Schema } from "effect";

import { base64UrlOf } from "../base64-url.ts";
import { scopeOf } from "./mcp-authorization-request.ts";
import type { McpAuthorizationRequest } from "./mcp-authorization-request.ts";
import { mcpServerOriginOf } from "./mcp-catalog.ts";
import type { FetchFunction } from "./mcp-outbound-guard.ts";
import { withinDeadline } from "./oauth-deadline.ts";
import { OAuthDiscoveryFailedError } from "./oauth-discovery.ts";
import type { OAuthDiscovery } from "./oauth-discovery.ts";
import { secretMethodNames } from "./oauth-secret-method.ts";
import type { SecretMethodName } from "./oauth-secret-method.ts";

const RegistrationSchema = Schema.Struct({
  client_id: Schema.String,
  client_secret: Schema.optionalKey(Schema.String),
  token_endpoint_auth_method: Schema.optionalKey(Schema.String),
});

const decodeRegistration = Schema.decodeUnknownSync(RegistrationSchema);

const randomToken = () =>
  base64UrlOf(crypto.getRandomValues(new Uint8Array(32)));

const challengeOf = async (verifier: string) =>
  base64UrlOf(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))
    )
  );

export const ClientAuthMethodSchema = Schema.Literals(["basic", "post"]);

export const PendingOAuthSchema = Schema.Struct({
  ownerId: Schema.String,
  catalogId: Schema.String,
  serverOrigin: Schema.optionalKey(Schema.String),
  sealedCodeVerifier: Schema.String,
  clientId: Schema.String,
  sealedClientSecret: Schema.optionalKey(Schema.String),
  clientAuthMethod: Schema.optionalKey(ClientAuthMethodSchema),
  clientRegistration: Schema.optionalKey(Schema.Literal("pre_registered")),
  registeredAuthMethod: Schema.optionalKey(Schema.Literals(secretMethodNames)),
  redirectUrl: Schema.String,
  issuer: Schema.String,
  issuerIsRequired: Schema.Boolean,
  tokenEndpoint: Schema.String,
  revocationEndpoint: Schema.optionalKey(Schema.String),
  expiresAtMillis: Schema.Number,
});

export type PendingOAuth = typeof PendingOAuthSchema.Type;

export const pendingOAuthOf = (stored: unknown) =>
  Option.getOrUndefined(Schema.decodeUnknownOption(PendingOAuthSchema)(stored));

export interface OAuthStartInput {
  readonly send: FetchFunction;
  readonly discovery: OAuthDiscovery;
  readonly catalogId: string;
  readonly serverUrl: string;
  readonly authorizationRequest: McpAuthorizationRequest | undefined;
  readonly redirectUrl: string;
  readonly clientName: string;
  readonly ownerId: string;
  readonly routingId: string;
  readonly sealVerifier: (nonce: string, verifier: string) => Promise<string>;
  readonly sealClientSecret: (nonce: string, secret: string) => Promise<string>;
  readonly nowMillis: number;
  readonly lifetimeMillis: number;
}

const authMethodOf = (method: string | undefined) => {
  if (method === "client_secret_post") {
    return "post";
  }
  if (
    method === undefined ||
    method === "client_secret_basic" ||
    method === "none"
  ) {
    return "basic";
  }
  throw new OAuthDiscoveryFailedError(
    "The authorization server needs a client authentication method that is not supported"
  );
};

interface RegisteredClient {
  readonly clientId: string;
  readonly clientSecret: string | undefined;
  readonly clientAuthMethod: "basic" | "post" | undefined;
  readonly clientRegistration?: "pre_registered";
  readonly registeredAuthMethod?: SecretMethodName | undefined;
}

const dynamicallyRegisteredClient = async (
  { send, redirectUrl, clientName }: OAuthStartInput,
  endpoint: string
): Promise<RegisteredClient> =>
  await withinDeadline(async (signal) => {
    const response = await send(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        client_name: clientName,
        redirect_uris: [redirectUrl],
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
      }),
      signal,
    });
    if (!response.ok) {
      throw new OAuthDiscoveryFailedError(
        "The client registration was refused"
      );
    }
    const registration = decodeRegistration(await response.json<unknown>());
    return {
      clientId: registration.client_id,
      clientSecret: registration.client_secret,
      clientAuthMethod:
        registration.client_secret === undefined
          ? undefined
          : authMethodOf(registration.token_endpoint_auth_method),
    };
  });

const registeredClient = async (
  input: OAuthStartInput
): Promise<RegisteredClient> => {
  const { client } = input.discovery;
  switch (client.mode) {
    case "PreRegistered": {
      return {
        clientId: client.clientId,
        clientSecret: client.secret?.value,
        clientAuthMethod: client.secret?.method,
        clientRegistration: "pre_registered",
        registeredAuthMethod: client.registeredMethod,
      };
    }
    case "CIMD": {
      return {
        clientId: client.clientId,
        clientSecret: undefined,
        clientAuthMethod: undefined,
      };
    }
    case "DCR": {
      return await dynamicallyRegisteredClient(
        input,
        client.registrationEndpoint
      );
    }
    default: {
      return client satisfies never;
    }
  }
};

const authorizationEndpointOf = ({
  discovery,
  authorizationRequest,
}: OAuthStartInput) => {
  const url = new URL(discovery.server.authorization_endpoint);
  for (const [name, value] of Object.entries(
    authorizationRequest?.parameters ?? {}
  )) {
    url.searchParams.set(name, value);
  }
  const scope = scopeOf(authorizationRequest?.scopes) ?? discovery.serverScope;
  url.searchParams.delete("scope");
  if (scope !== undefined) {
    url.searchParams.set("scope", scope);
  }
  return url;
};

export interface StartedOAuth {
  readonly nonce: string;
  readonly pending: PendingOAuth;
  readonly authorizationUrl: string;
}

export const startOAuth = async (
  input: OAuthStartInput
): Promise<StartedOAuth> => {
  const {
    clientId,
    clientSecret,
    clientAuthMethod,
    clientRegistration,
    registeredAuthMethod,
  } = await registeredClient(input);
  const codeVerifier = randomToken();
  const nonce = randomToken();
  const url = authorizationEndpointOf(input);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", input.redirectUrl);
  url.searchParams.set("code_challenge", await challengeOf(codeVerifier));
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("state", `${input.routingId}.${nonce}`);
  url.searchParams.set("resource", input.serverUrl);
  return {
    nonce,
    authorizationUrl: url.toString(),
    pending: {
      ownerId: input.ownerId,
      catalogId: input.catalogId,
      serverOrigin: mcpServerOriginOf(input),
      sealedCodeVerifier: await input.sealVerifier(nonce, codeVerifier),
      clientId,
      ...(clientRegistration === undefined ? {} : { clientRegistration }),
      ...(registeredAuthMethod === undefined ? {} : { registeredAuthMethod }),
      ...(clientSecret === undefined || clientAuthMethod === undefined
        ? {}
        : {
            clientAuthMethod,
            sealedClientSecret: await input.sealClientSecret(
              nonce,
              clientSecret
            ),
          }),
      redirectUrl: input.redirectUrl,
      issuer: input.discovery.server.issuer,
      issuerIsRequired:
        input.discovery.server
          .authorization_response_iss_parameter_supported === true,
      tokenEndpoint: input.discovery.server.token_endpoint,
      ...(input.discovery.revocationEndpoint === undefined
        ? {}
        : { revocationEndpoint: input.discovery.revocationEndpoint }),
      expiresAtMillis: input.nowMillis + input.lifetimeMillis,
    },
  };
};
