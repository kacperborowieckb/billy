import { beforeEach, describe, expect, it } from "vitest";

import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { bearerParameterOf } from "../src/mcp/bearer-challenge.ts";
import {
  clientTestMcpCatalogId,
  testMcpCatalogId,
} from "../src/mcp/mcp-test-catalog.ts";
import { fakeMcpServer, fakeOperatorClients, resetFakes } from "./fakes.ts";
import {
  loginOf,
  postConsent,
  startedAuthorizationOf,
} from "./mcp-connect-requests.ts";
import { fakeSearchFingerprint } from "./mcp-fake-fingerprint.ts";
import {
  approvedCallback,
  hubOf,
  issuer,
  newTelegramUserId,
  ownerWhoWroteToTheAgent,
} from "./mcp-oauth-flow.ts";

const { oauth } = fakeMcpServer;

const entryScope =
  "https://mcp.test.example/auth/pages.readonly https://mcp.test.example/auth/pages.drafts";

const startedSignIn = async (catalogId: string) => {
  const telegramUserId = newTelegramUserId();
  const ownerId = await ownerWhoWroteToTheAgent(telegramUserId);
  const login = await loginOf(telegramUserId, ownerId);
  login.set("c", catalogId);
  const authorization = await startedAuthorizationOf(await postConsent(login));
  return { ownerId, authorization };
};

beforeEach(() => {
  resetFakes();
  oauth.issueFreshTokens(true);
  fakeOperatorClients.secret = JSON.stringify({
    [clientTestMcpCatalogId]: { issuer, client_id: "operator-client-320" },
  });
});

describe("the scope of the authorization request", () => {
  it.each([
    [
      "the scopes of the resource metadata",
      () => {
        oauth.advertiseScopes(["notes.read", "notes.write"]);
      },
      "notes.read notes.write",
    ],
    [
      "the scopes of resource metadata that lists no authorization server",
      () => {
        oauth.listNoAuthorizationServer();
      },
      "pages.read pages.write",
    ],
    [
      "the scope of the challenge before the resource metadata",
      () => {
        oauth.challengeWithScope("files:read files:write");
      },
      "files:read files:write",
    ],
    [
      "the resource metadata when the challenge scope is empty",
      () => {
        oauth.challengeWithScope("");
      },
      "pages.read pages.write",
    ],
  ])("is %s", async (_name, arrange, scope) => {
    arrange();

    const { authorization } = await startedSignIn(testMcpCatalogId);

    expect(authorization.searchParams.get("scope")).toBe(scope);
  });

  it("is the scopes of the catalog entry before the scopes of the server", async () => {
    oauth.challengeWithScope("files:read");

    const { authorization } = await startedSignIn(clientTestMcpCatalogId);

    expect(authorization.searchParams.get("scope")).toBe(entryScope);
  });

  it.each([
    ["no scopes", undefined],
    ["an empty list of scopes", []],
    ["scopes that are not a list", "pages.read"],
  ])(
    "is absent when the server names %s, and the server refuses the request",
    async (_name, scopes) => {
      oauth.advertiseScopes(scopes);

      const { authorization } = await startedSignIn(testMcpCatalogId);
      const answer = await oauth.answer(new Request(authorization));

      expect(authorization.searchParams.has("scope")).toBe(false);
      expect(answer?.status).toBe(400);
      expect(await answer?.json()).toEqual({ error: "invalid_scope" });
    }
  );
});

describe("a scope in the query of the authorization endpoint", () => {
  it.each([
    ["is removed when no source names a scope", undefined, null],
    ["is replaced by the selected scope", ["pages.read"], "pages.read"],
  ])("%s", async (_name, scopes, sent) => {
    oauth.useAuthorizationQuery("?scope=admin&tenant=one");
    oauth.advertiseScopes(scopes);

    const { authorization } = await startedSignIn(testMcpCatalogId);

    expect(authorization.searchParams.get("scope")).toBe(sent);
    expect(authorization.searchParams.get("tenant")).toBe("one");
  });
});

describe("the scope of a WWW-Authenticate header", () => {
  it.each([
    ['Bearer scope="files:read"', "files:read"],
    ['Bearer scope = "files:read"', "files:read"],
    ["bearer SCOPE=files:read", "files:read"],
    [
      'Bearer realm="OAuth", resource_metadata="https://a.example/prm", scope="a b"',
      "a b",
    ],
    [
      'Basic realm="scope=", scope="basic-only", Bearer scope="files:read"',
      "files:read",
    ],
    ['Basic dXNlcg==, Bearer scope="files:read"', "files:read"],
    ['Bearer error_description="no \\"scope=x\\" here", scope="real"', "real"],
    ['Bearer scope="files:read", Basic scope="basic-only"', "files:read"],
    ['Basic scope="basic-only"', undefined],
    ['scope="no-scheme"', undefined],
    ['Bearer error_description="scope=hidden"', undefined],
    ['Bearer insufficient_scope="other"', undefined],
    ["", undefined],
  ])("is read from %s", (header, scope) => {
    expect(bearerParameterOf(header, "scope")).toBe(scope);
  });
});

describe("the authorization parameters of a catalog entry", () => {
  it("are in the authorization URL and in no token request", async () => {
    const { ownerId, authorization } = await startedSignIn(
      clientTestMcpCatalogId
    );
    oauth.requireToken(true);
    const callback = await approvedCallback(authorization);
    oauth.expireAccessToken();
    const refreshed = await hubOf(ownerId).callTool({
      catalogId: clientTestMcpCatalogId,
      tool: "search",
      arguments: { query: "reading" },
      expectedFingerprint: fakeSearchFingerprint,
      connectTimeoutMillis: defaultBehaviorConfig.mcpConnectTimeoutMillis,
      callTimeoutMillis: defaultBehaviorConfig.mcpCallTimeoutMillis,
    });

    expect(callback.status).toBe(200);
    expect(refreshed._tag).toBe("Result");
    expect(oauth.refreshRequests).toHaveLength(1);
    expect(Object.fromEntries(authorization.searchParams)).toMatchObject({
      access_type: "offline",
      prompt: "consent",
      client_id: "operator-client-320",
      scope: entryScope,
    });
    const sentNames = oauth.tokenRequests.flatMap((request) =>
      Object.keys(request)
    );
    for (const name of ["access_type", "prompt", "scope"]) {
      expect(sentNames).not.toContain(name);
    }
  });

  it("are absent for an entry that names none", async () => {
    const { authorization } = await startedSignIn(testMcpCatalogId);

    expect(authorization.searchParams.has("access_type")).toBe(false);
    expect(authorization.searchParams.has("prompt")).toBe(false);
  });
});
