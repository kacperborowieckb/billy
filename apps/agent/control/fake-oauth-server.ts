import {
  answerFakeAuthorization,
  answerFakeScopeChallenge,
  isFakeAuthorizationRequest,
} from "./fake-oauth-authorization.ts";
import { authenticatesFakeClient } from "./fake-oauth-client.ts";
import type { FakeRegisteredClient } from "./fake-oauth-client.ts";
import { identityFieldsOf } from "./fake-oauth-identity.ts";
import { createFakeRefreshGrant } from "./fake-oauth-refresh.ts";
import { answerFakeRegistration } from "./fake-oauth-registration.ts";
import { createFakeRevocationEndpoint } from "./fake-oauth-revocation.ts";
import { fakeOAuthSecrets } from "./fake-oauth-secrets.ts";
import {
  answerInvalidChallengeLayout,
  answerTenantLayout,
} from "./fake-oauth-tenant-layout.ts";
import { formOf } from "./request-form.ts";

export { fakeOAuthSecrets } from "./fake-oauth-secrets.ts";

export const fakeSupportedScopes: readonly string[] = [
  "pages.read",
  "pages.write",
];

export const createFakeOAuthServer = () => {
  const refresh = createFakeRefreshGrant(fakeOAuthSecrets.refreshToken);
  const revocation = createFakeRevocationEndpoint();
  const registrations: unknown[] = [];
  const tokenRequests: Record<string, string>[] = [];
  const state = {
    supportsClientIdMetadata: true,
    supportsPkce: true,
    sendsIssuer: true,
    tokenLoginRefused: false,
    requiresClientSecret: false,
    freshTokens: false,
    exchanges: 0,
    registeredMethod: "client_secret_post" as string,
    preRegistered: undefined as FakeRegisteredClient | undefined,
    authMethods: undefined as readonly string[] | undefined,
    tokenHold: Promise.resolve(undefined) as Promise<undefined>,
    metadataHold: Promise.resolve(undefined) as Promise<undefined>,
    heldMetadata: 0,
    withRefreshToken: true,
    withAccountName: true,
    workspaceName: undefined as string | undefined,
    idTokenEmail: undefined as string | undefined,
    requiresToken: false,
    tokenEndpoint: undefined as string | undefined,
    authorizationQuery: "",
    listsAuthorizationServer: true,
    supportedScopes: fakeSupportedScopes as unknown,
    challengedScope: undefined as string | undefined,
    layout: "root" as
      | "root"
      | "challenged_tenant"
      | "root_metadata_only"
      | "root_issuer_with_slash"
      | "invalid_challenge"
      | "hanging_metadata",
  };

  const metadataOf = (issuer: string) => ({
    issuer,
    authorization_endpoint: `${issuer}/authorize${state.authorizationQuery}`,
    registration_endpoint: `${issuer}/register`,
    ...(state.authMethods === undefined
      ? {}
      : { token_endpoint_auth_methods_supported: state.authMethods }),
    token_endpoint: state.tokenEndpoint ?? `${issuer}/token`,
    ...revocation.metadataOf(issuer),
    authorization_response_iss_parameter_supported: state.sendsIssuer,
    response_types_supported: ["code"],
    code_challenge_methods_supported: state.supportsPkce ? ["S256"] : [],
    client_id_metadata_document_supported: state.supportsClientIdMetadata,
  });

  const currentAccessToken = () =>
    state.freshTokens
      ? `${fakeOAuthSecrets.accessToken}-${state.exchanges}`
      : fakeOAuthSecrets.accessToken;

  const hasClientSecret = (request: Request, form: URLSearchParams) =>
    state.registeredMethod === "client_secret_basic"
      ? request.headers.get("Authorization") ===
        `Basic ${btoa(`fake-dcr-client:${fakeOAuthSecrets.clientSecret}`)}`
      : form.get("client_secret") === fakeOAuthSecrets.clientSecret;

  const refusesClient = (request: Request, form: URLSearchParams) => {
    if (state.preRegistered !== undefined) {
      return !authenticatesFakeClient(state.preRegistered, request, form);
    }
    return state.requiresClientSecret && !hasClientSecret(request, form);
  };

  const answerToken = async (request: Request) => {
    const form = await formOf(request);
    tokenRequests.push(Object.fromEntries(form));
    await state.tokenHold;
    if (refusesClient(request, form)) {
      return Response.json({ error: "invalid_client" }, { status: 401 });
    }
    if (form.get("grant_type") === "refresh_token") {
      return refresh.answer(form, () => {
        state.exchanges += 1;
        return currentAccessToken();
      });
    }
    if (
      state.tokenLoginRefused ||
      form.get("grant_type") !== "authorization_code" ||
      form.get("code") !== fakeOAuthSecrets.authorizationCode
    ) {
      return Response.json({ error: "invalid_grant" }, { status: 400 });
    }
    state.exchanges += 1;
    refresh.accept(fakeOAuthSecrets.refreshToken);
    return Response.json({
      access_token: currentAccessToken(),
      token_type: "Bearer",
      expires_in: 3600,
      ...(state.withRefreshToken
        ? { refresh_token: fakeOAuthSecrets.refreshToken }
        : {}),
      ...identityFieldsOf(state),
    });
  };

  const answer = async (request: Request) => {
    if (new URL(request.url).pathname.includes("/.well-known/")) {
      state.heldMetadata += 1;
      await state.metadataHold;
    }
    if (await revocation.takes(request)) {
      return revocation.answer(request);
    }
    if (
      request.method === "POST" &&
      new URL(request.url).pathname.endsWith("/token")
    ) {
      return answerToken(request);
    }
    if (isFakeAuthorizationRequest(request)) {
      return answerFakeAuthorization(new URL(request.url), state);
    }
    if (
      state.layout === "hanging_metadata" &&
      /oauth-protected-resource|openid-configuration/u.test(request.url)
    ) {
      return new Response(new ReadableStream(), { status: 200 });
    }
    if (state.layout === "invalid_challenge") {
      const broken = answerInvalidChallengeLayout(request);
      if (broken !== null) {
        return broken;
      }
    }
    if (
      (state.layout === "challenged_tenant" ||
        state.layout === "root_metadata_only") &&
      !request.url.includes("/register")
    ) {
      return answerTenantLayout(request, state.layout, metadataOf);
    }
    const url = new URL(request.url);
    const { origin } = url;
    if (url.pathname.startsWith("/.well-known/oauth-protected-resource")) {
      return Response.json({
        resource: `${origin}/mcp`,
        ...(state.listsAuthorizationServer
          ? {
              authorization_servers: [
                state.layout === "root_issuer_with_slash"
                  ? `${origin}/`
                  : origin,
              ],
            }
          : {}),
        scopes_supported: state.supportedScopes,
      });
    }
    if (url.pathname.startsWith("/.well-known/oauth-authorization-server")) {
      return Response.json(metadataOf(origin));
    }
    if (url.pathname.endsWith("/register") && request.method === "POST") {
      const metadata = (await request.json()) as Record<string, unknown>;
      registrations.push(metadata);
      return answerFakeRegistration(metadata, {
        method: state.registeredMethod,
        secret: fakeOAuthSecrets.clientSecret,
      });
    }
    return answerFakeScopeChallenge(request, state.challengedScope);
  };

  return {
    answer,
    registrations,
    tokenRequests,
    ...revocation.exposed,
    get requiresToken() {
      return state.requiresToken;
    },
    requireToken: (required: boolean) => {
      state.requiresToken = required;
    },
    useTokenEndpoint: (endpoint: string) => {
      state.tokenEndpoint = endpoint;
    },
    useAuthorizationQuery: (query: string) => {
      state.authorizationQuery = query;
    },
    sendIssuer: (sent: boolean) => {
      state.sendsIssuer = sent;
    },
    currentAccessToken,
    issueFreshTokens: (fresh: boolean) => {
      state.freshTokens = fresh;
    },
    get heldMetadataRequests() {
      return state.heldMetadata;
    },
    holdMetadataRequests: () => {
      const { promise, resolve } = Promise.withResolvers<undefined>();
      state.metadataHold = promise;
      state.heldMetadata = 0;
      return () => resolve(undefined);
    },
    holdTokenRequests: () => {
      const { promise, resolve } = Promise.withResolvers<undefined>();
      state.tokenHold = promise;
      return () => resolve(undefined);
    },
    acceptOnlyClient: (client: FakeRegisteredClient | undefined) => {
      state.preRegistered = client;
      state.authMethods = client === undefined ? undefined : [client.method];
    },
    advertiseAuthMethods: (methods: readonly string[]) => {
      state.authMethods = methods;
    },
    registerWithMethod: (method: string) => {
      state.registeredMethod = method;
    },
    requireClientSecret: (required: boolean) => {
      state.requiresClientSecret = required;
    },
    refuseCodes: (refused: boolean) => {
      state.tokenLoginRefused = refused;
    },
    expireAccessToken: () => {
      state.exchanges += 1;
    },
    ...refresh.controls,
    get refreshRequests() {
      return tokenRequests.filter(
        (request) => request["grant_type"] === "refresh_token"
      );
    },
    sendRefreshToken: (sent: boolean) => {
      state.withRefreshToken = sent;
    },
    sendAccountName: (sent: boolean) => {
      state.withAccountName = sent;
    },
    sendWorkspaceName: (name: string | undefined) => {
      state.workspaceName = name;
    },
    sendIdTokenEmail: (email: string | undefined) => {
      state.idTokenEmail = email;
    },
    supportClientIdMetadata: (supported: boolean) => {
      state.supportsClientIdMetadata = supported;
    },
    listNoAuthorizationServer: () => {
      state.listsAuthorizationServer = false;
    },
    advertiseScopes: (scopes: unknown) => {
      state.supportedScopes = scopes;
    },
    challengeWithScope: (scope: string) => {
      state.challengedScope = scope;
    },
    useLayout: (layout: typeof state.layout) => {
      state.layout = layout;
    },
    supportPkce: (supported: boolean) => {
      state.supportsPkce = supported;
    },
    reset: () => {
      state.supportsClientIdMetadata = true;
      state.supportsPkce = true;
      state.layout = "root";
      state.sendsIssuer = true;
      state.tokenLoginRefused = false;
      state.requiresClientSecret = false;
      state.freshTokens = false;
      state.exchanges = 0;
      state.registeredMethod = "client_secret_post";
      state.preRegistered = undefined;
      state.authMethods = undefined;
      state.tokenHold = Promise.resolve(undefined);
      state.metadataHold = Promise.resolve(undefined);
      state.withRefreshToken = true;
      refresh.reset();
      revocation.reset();
      state.withAccountName = true;
      state.workspaceName = undefined;
      state.idTokenEmail = undefined;
      state.requiresToken = false;
      state.tokenEndpoint = undefined;
      state.authorizationQuery = "";
      state.listsAuthorizationServer = true;
      state.supportedScopes = fakeSupportedScopes;
      state.challengedScope = undefined;
      registrations.length = 0;
      tokenRequests.length = 0;
    },
  };
};
