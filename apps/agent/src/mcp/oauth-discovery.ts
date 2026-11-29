import { Option, Schema } from "effect";

import { bearerParameterOf } from "./bearer-challenge.ts";
import { scopeOf } from "./mcp-authorization-request.ts";
import { McpOperatorClientIssuerError } from "./mcp-operator-client-issuer-error.ts";
import type { OperatorClient } from "./mcp-operator-clients.ts";
import { refusedReasonOf } from "./mcp-outbound-guard.ts";
import type { FetchFunction } from "./mcp-outbound-guard.ts";
import { withinDeadline } from "./oauth-deadline.ts";
import {
  secretMethodNames,
  secretMethodOfName,
} from "./oauth-secret-method.ts";
import type { SecretMethodName } from "./oauth-secret-method.ts";

const ProtectedResourceSchema = Schema.Struct({
  authorization_servers: Schema.optionalKey(Schema.Array(Schema.String)),
});

const SupportedScopesSchema = Schema.Struct({
  scopes_supported: Schema.Array(Schema.String),
});

const AuthorizationServerSchema = Schema.Struct({
  issuer: Schema.String,
  authorization_endpoint: Schema.String,
  token_endpoint: Schema.String,
  authorization_response_iss_parameter_supported: Schema.optionalKey(
    Schema.Boolean
  ),
  registration_endpoint: Schema.optionalKey(Schema.String),
  revocation_endpoint: Schema.optionalKey(Schema.String),
  code_challenge_methods_supported: Schema.optionalKey(
    Schema.Array(Schema.String)
  ),
  client_id_metadata_document_supported: Schema.optionalKey(Schema.Boolean),
  token_endpoint_auth_methods_supported: Schema.optionalKey(
    Schema.Array(Schema.String)
  ),
});

export type AuthorizationServer = typeof AuthorizationServerSchema.Type;

export interface ClientSecret {
  readonly value: string;
  readonly method: "basic" | "post";
}

export type OAuthClientSource =
  | {
      readonly mode: "PreRegistered";
      readonly clientId: string;
      readonly secret: ClientSecret | undefined;
      readonly registeredMethod: SecretMethodName | undefined;
    }
  | { readonly mode: "CIMD"; readonly clientId: string }
  | { readonly mode: "DCR"; readonly registrationEndpoint: string };

export type OAuthClientMode = OAuthClientSource["mode"];

export interface OAuthDiscovery {
  readonly server: AuthorizationServer;
  readonly client: OAuthClientSource;
  readonly revocationEndpoint: string | undefined;
  readonly serverScope: string | undefined;
}

export class OAuthDiscoveryFailedError extends Error {
  override readonly name = "OAuthDiscoveryFailedError";
}

const decodeProtectedResource = Schema.decodeUnknownOption(
  ProtectedResourceSchema
);
const decodeSupportedScopes = Schema.decodeUnknownOption(SupportedScopesSchema);
const decodeAuthorizationServer = Schema.decodeUnknownOption(
  AuthorizationServerSchema
);

const wellKnownUrls = (base: URL, suffix: string) => {
  const path = base.pathname === "/" ? "" : base.pathname.replace(/\/+$/u, "");
  const { origin } = base;
  return [
    `${origin}/.well-known/${suffix}${path}`,
    `${origin}/.well-known/${suffix}`,
  ];
};

const fetchJson = async (send: FetchFunction, url: string) => {
  try {
    return await withinDeadline(async (signal) => {
      const response = await send(url, {
        headers: { Accept: "application/json" },
        signal,
      });
      return response.ok
        ? Option.some(await response.json<unknown>())
        : Option.none<unknown>();
    });
  } catch {
    return Option.none<unknown>();
  }
};

const resourceMetadataPattern = /resource_metadata="(?<url>[^"]+)"/iu;

const initializeBody = JSON.stringify({
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "billy-mcp-hub", version: "1.0.0" },
  },
});

interface InitialChallenge {
  readonly metadataUrls: readonly string[];
  readonly scope: string | undefined;
}

const noChallenge: InitialChallenge = { metadataUrls: [], scope: undefined };

const challengeOfResponse = (response: Response): InitialChallenge => {
  const challenge = response.headers.get("WWW-Authenticate") ?? "";
  const url = resourceMetadataPattern.exec(challenge)?.groups?.["url"];
  const scope = bearerParameterOf(challenge, "scope");
  return {
    metadataUrls: url !== undefined && URL.canParse(url) ? [url] : [],
    scope: scopeOf(scope?.split(" ")),
  };
};

const initialChallengeOf = async (send: FetchFunction, serverUrl: URL) => {
  try {
    const response = await withinDeadline((signal) =>
      send(serverUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body: initializeBody,
        signal,
      })
    );
    return challengeOfResponse(response);
  } catch {
    return noChallenge;
  }
};

const resourceOf = (answer: unknown) => ({
  issuer: decodeProtectedResource(answer).pipe(
    Option.flatMap((metadata) =>
      Option.fromNullishOr(metadata.authorization_servers?.at(0))
    ),
    Option.getOrUndefined
  ),
  supportedScope: decodeSupportedScopes(answer).pipe(
    Option.map((metadata) => scopeOf(metadata.scopes_supported)),
    Option.getOrUndefined
  ),
});

const protectedResourceOf = async (send: FetchFunction, serverUrl: URL) => {
  const challenge = await initialChallengeOf(send, serverUrl);
  const urls = [
    ...challenge.metadataUrls,
    ...wellKnownUrls(serverUrl, "oauth-protected-resource"),
  ];
  const answers = await Promise.all(urls.map((url) => fetchJson(send, url)));
  const resources = answers.flatMap((answer) =>
    Option.toArray(answer.pipe(Option.map(resourceOf)))
  );
  const resource =
    resources.find(({ issuer }) => issuer !== undefined) ??
    resources.find(({ supportedScope }) => supportedScope !== undefined);
  return {
    issuer: resource?.issuer ?? serverUrl.origin,
    serverScope: challenge.scope ?? resource?.supportedScope,
  };
};

const originWithEmptyPathSlash = /^https?:\/\/[^/?#]+\/$/u;

const withoutEmptyPathSlash = (issuer: string) =>
  originWithEmptyPathSlash.test(issuer) ? issuer.slice(0, -1) : issuer;

const isSameIssuer = (metadataIssuer: string, selectedIssuer: string) =>
  withoutEmptyPathSlash(metadataIssuer) ===
  withoutEmptyPathSlash(selectedIssuer);

const matchingMetadata = async (
  send: FetchFunction,
  urls: readonly string[],
  issuer: string
) => {
  const answers = await Promise.all(urls.map((url) => fetchJson(send, url)));
  return answers
    .map((answer) => answer.pipe(Option.flatMap(decodeAuthorizationServer)))
    .find(
      (candidate) =>
        Option.isSome(candidate) && isSameIssuer(candidate.value.issuer, issuer)
    );
};

const isHttps = (value: string) =>
  URL.canParse(value) && new URL(value).protocol === "https:";

const secretMethodOf = (
  server: AuthorizationServer,
  registered: SecretMethodName | undefined
) => {
  const supported = server.token_endpoint_auth_methods_supported ?? [
    "client_secret_basic",
  ];
  const usable = registered === undefined ? secretMethodNames : [registered];
  const name = usable.find((candidate) => supported.includes(candidate));
  if (name === undefined) {
    throw new OAuthDiscoveryFailedError(
      "The authorization server needs a client authentication method that is not supported"
    );
  }
  return secretMethodOfName(name);
};

const preRegisteredSourceOf = (
  server: AuthorizationServer,
  {
    issuer,
    client_id: clientId,
    client_secret: secret,
    token_endpoint_auth_method: registered,
  }: OperatorClient
): OAuthClientSource => {
  if (server.issuer !== issuer) {
    throw new McpOperatorClientIssuerError(
      "The Operator client belongs to another authorization server"
    );
  }
  return {
    mode: "PreRegistered",
    clientId,
    registeredMethod: registered,
    secret:
      secret === undefined
        ? undefined
        : { value: secret, method: secretMethodOf(server, registered) },
  };
};

const clientSourceOf = (
  server: AuthorizationServer,
  {
    operatorClient,
    clientMetadataUrl,
  }: Pick<OAuthDiscoveryInput, "operatorClient" | "clientMetadataUrl">
): OAuthClientSource => {
  if (operatorClient !== undefined) {
    return preRegisteredSourceOf(server, operatorClient);
  }
  if (
    server.client_id_metadata_document_supported === true &&
    clientMetadataUrl !== undefined &&
    isHttps(clientMetadataUrl)
  ) {
    return { mode: "CIMD", clientId: clientMetadataUrl };
  }
  if (server.registration_endpoint === undefined) {
    throw new OAuthDiscoveryFailedError(
      "The authorization server accepts no client"
    );
  }
  return { mode: "DCR", registrationEndpoint: server.registration_endpoint };
};

export interface OAuthDiscoveryInput {
  readonly send: FetchFunction;
  readonly allowedOrigins: readonly string[];
  readonly serverUrl: string;
  readonly clientMetadataUrl: string | undefined;
  readonly operatorClient: OperatorClient | undefined;
}

export const discoverOAuth = async ({
  send,
  allowedOrigins,
  serverUrl,
  clientMetadataUrl,
  operatorClient,
}: OAuthDiscoveryInput): Promise<OAuthDiscovery> => {
  const { issuer: issuerText, serverScope } = await protectedResourceOf(
    send,
    new URL(serverUrl)
  );
  const issuer = new URL(issuerText);
  const server = await matchingMetadata(
    send,
    [
      ...wellKnownUrls(issuer, "oauth-authorization-server"),
      ...wellKnownUrls(issuer, "openid-configuration"),
      `${issuerText.replace(/\/+$/u, "")}/.well-known/openid-configuration`,
    ],
    issuerText
  );
  if (server === undefined || Option.isNone(server)) {
    throw new OAuthDiscoveryFailedError(
      "The authorization server has no metadata"
    );
  }
  if (!server.value.code_challenge_methods_supported?.includes("S256")) {
    throw new OAuthDiscoveryFailedError(
      "The authorization server has no PKCE S256"
    );
  }
  const endpoints = [
    server.value.authorization_endpoint,
    server.value.token_endpoint,
    ...(server.value.registration_endpoint === undefined
      ? []
      : [server.value.registration_endpoint]),
  ];
  if (
    endpoints.some(
      (endpoint) =>
        !URL.canParse(endpoint) ||
        refusedReasonOf(new URL(endpoint), allowedOrigins) !== undefined
    )
  ) {
    throw new OAuthDiscoveryFailedError(
      "An endpoint of the authorization server is not a public HTTPS address"
    );
  }
  const client = clientSourceOf(server.value, {
    operatorClient,
    clientMetadataUrl,
  });
  const revocation = server.value.revocation_endpoint;
  const revocationEndpoint =
    revocation !== undefined &&
    URL.canParse(revocation) &&
    refusedReasonOf(new URL(revocation), allowedOrigins) === undefined
      ? revocation
      : undefined;
  return {
    server: server.value,
    client,
    revocationEndpoint,
    serverScope,
  };
};
