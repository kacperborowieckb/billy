import {
  abortAllDurableObjects,
  env,
  runInDurableObject,
} from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import {
  apiKeyTestMcpCatalogId,
  clientTestMcpCatalogId,
  testMcpCatalogId,
} from "../src/mcp/mcp-test-catalog.ts";
import { mcpCallFingerprintOf } from "../src/mcp/mcp-tool-fingerprint.ts";
import { connectMcpServerToolName } from "../src/mcp/mcp-tool-names.ts";
import { SealedCredentials } from "../src/mcp/sealed-credentials.ts";
import {
  open,
  parseSealKeyring,
  seal,
  sealingContextOf,
} from "../src/mcp/token-seal.ts";
import {
  fakeCatalogServer,
  fakeMcpServer,
  fakeModel,
  fakeOperatorClients,
  fakeTelegram,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import {
  authorizationUrlOf,
  getConsent,
  loginOf,
  nowSeconds,
  pendingOAuthCountOf,
  postConsent,
  startedAuthorizationOf,
} from "./mcp-connect-requests.ts";
import { fakeSearchFingerprint } from "./mcp-fake-fingerprint.ts";
import {
  agentOf,
  approvedCallback,
  everythingStoredFor,
  goodCallback,
  hubOf,
  issuer,
  journalOf,
  newTelegramUserId,
  ownerWhoWroteToTheAgent,
  searchOf,
  statesOf,
} from "./mcp-oauth-flow.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";

const { oauth } = fakeMcpServer;

const clientId = "operator-client-51d0";
const clientSecret = "operator-client-secret-9c2f";
const apiKey = "owner-api-key-7b31";
const nextApiKey = "owner-api-key-next-e804";

const operatorClientsOf = (
  catalogId: string,
  client: {
    readonly client_id: string;
    readonly client_secret?: string;
    readonly issuer?: string;
    readonly token_endpoint_auth_method?: string;
  }
) => JSON.stringify({ [catalogId]: { issuer, ...client } });

const ownerOf = async () => {
  const telegramUserId = newTelegramUserId();
  const ownerId = await ownerWhoWroteToTheAgent(telegramUserId);
  let authDate = nowSeconds();
  const login = async (catalogId: string) => {
    authDate -= 1;
    const params = await loginOf(telegramUserId, ownerId, { authDate });
    params.set("c", catalogId);
    return params;
  };
  return { ownerId, telegramUserId, login };
};

type TestOwner = Awaited<ReturnType<typeof ownerOf>>;

const submitApiKey = (login: URLSearchParams, key: string) => {
  const form = new URLSearchParams(login);
  form.set("api_key", key);
  return postConsent(form);
};

const storedSearchFingerprintOf = async (
  ownerId: string,
  catalogId: string
) => {
  const agent = await agentOf(ownerId);
  const definitions = await agent.mcpToolDefinitions(catalogId);
  const search = definitions.find(({ name }) => name === "search");
  if (search === undefined) {
    throw new Error("The stored tool copy has no search tool");
  }
  return mcpCallFingerprintOf(search);
};

const callOf = (
  ownerId: string,
  catalogId: string,
  expectedFingerprint = fakeSearchFingerprint
) =>
  hubOf(ownerId).callTool({
    catalogId,
    tool: "search",
    arguments: { query: "reading" },
    expectedFingerprint,
    connectTimeoutMillis: defaultBehaviorConfig.mcpConnectTimeoutMillis,
    callTimeoutMillis: defaultBehaviorConfig.mcpCallTimeoutMillis,
  });

const tagOf = async (ownerId: string, catalogId: string) => {
  const outcome = await callOf(ownerId, catalogId);
  return outcome._tag;
};

const storedKeysOf = (ownerId: string) =>
  runInDurableObject(hubOf(ownerId), async (_instance, { storage }) => {
    const stored = await storage.list();
    return [...stored.keys()];
  });

const credentialKeysStoredFor = async (ownerId: string) => {
  const keys = await storedKeysOf(ownerId);
  return keys.filter((key) => /^(?:tokens|client|api-key):/u.test(key));
};

const connectWithClient = async ({ login }: TestOwner) => {
  const started = await postConsent(await login(clientTestMcpCatalogId));
  const authorization = await startedAuthorizationOf(started);
  const callback = await approvedCallback(authorization);
  expect(callback.status).toBe(200);
  return authorization;
};

const startWithClient = async ({ login }: TestOwner) => {
  const started = await postConsent(await login(clientTestMcpCatalogId));
  const authorization = await startedAuthorizationOf(started);
  return authorization.searchParams.get("state") ?? "";
};

const changeClient = () => {
  fakeOperatorClients.secret = operatorClientsOf(clientTestMcpCatalogId, {
    client_id: `${clientId}-next`,
  });
};

const useClientWithMethod = (method?: string) => {
  fakeOperatorClients.secret = operatorClientsOf(clientTestMcpCatalogId, {
    client_id: clientId,
    client_secret: clientSecret,
    ...(method === undefined ? {} : { token_endpoint_auth_method: method }),
  });
};

const connectWithApiKey = async ({ login }: TestOwner, key = apiKey) => {
  const response = await submitApiKey(await login(apiKeyTestMcpCatalogId), key);
  expect(response.status).toBe(200);
  return response.text();
};

const consoleLines = () => {
  const lines: string[] = [];
  for (const level of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, level).mockImplementation((...values: unknown[]) => {
      lines.push(JSON.stringify(values));
    });
  }
  return lines;
};

const everythingThatLeftOrStayed = async (ownerId: string) =>
  [
    await everythingStoredFor(ownerId),
    JSON.stringify(await journalOf(ownerId)),
    JSON.stringify(fakeTelegram.sent),
    JSON.stringify(fakeModel.doGenerateCalls),
  ].join("\n");

beforeEach(() => {
  vi.restoreAllMocks();
  resetFakes();
  oauth.issueFreshTokens(true);
});

const questionWith =
  (value: string, requestState = "state-1", label = "Allow") =>
  () => ({
    resultType: "input_required",
    inputRequests: {
      confirm: {
        method: "elicitation/create",
        params: {
          mode: "form",
          message: `Allow ${apiKey}?`,
          requestedSchema: {
            type: "object",
            properties: {
              choice: {
                type: "string",
                enum: [value],
                enumNames: [label],
              },
            },
          },
        },
      },
    },
    requestState,
  });

describe("a pre-registered OAuth client", () => {
  beforeEach(() => {
    oauth.requireToken(true);
    fakeOperatorClients.secret = operatorClientsOf(clientTestMcpCatalogId, {
      client_id: clientId,
      client_secret: clientSecret,
    });
  });

  it.each(["client_secret_basic", "client_secret_post"] as const)(
    "signs in before CIMD and DCR and authenticates each token request with %s",
    async (method) => {
      oauth.acceptOnlyClient({ clientId, clientSecret, method });
      const logs = consoleLines();
      const owner = await ownerOf();

      const consent = await getConsent(
        await owner.login(clientTestMcpCatalogId)
      );
      const consentHtml = await consent.text();
      const authorization = await connectWithClient(owner);
      const first = await callOf(owner.ownerId, clientTestMcpCatalogId);
      oauth.expireAccessToken();
      const refreshed = await callOf(owner.ownerId, clientTestMcpCatalogId);
      const connectedDump = await everythingThatLeftOrStayed(owner.ownerId);
      await hubOf(owner.ownerId).disconnect(clientTestMcpCatalogId);

      expect(consentHtml).toContain("PreRegistered");
      expect(authorization.searchParams.get("client_id")).toBe(clientId);
      expect(oauth.registrations).toEqual([]);
      expect(first._tag).toBe("Result");
      expect(refreshed._tag).toBe("Result");
      expect(oauth.refreshRequests).toHaveLength(1);
      expect(
        oauth.tokenRequests.map((request) => request["client_secret"])
      ).toEqual(
        method === "client_secret_post"
          ? [clientSecret, clientSecret]
          : [undefined, undefined]
      );
      expect(oauth.revocationRequests).toHaveLength(2);
      expect(await credentialKeysStoredFor(owner.ownerId)).toEqual([]);
      for (const text of [
        consentHtml,
        authorization.toString(),
        connectedDump,
        logs.join("\n"),
      ]) {
        expect(text).not.toContain(clientSecret);
      }
    }
  );

  it("removes a client secret that the authorization server gives as the account name", async () => {
    oauth.sendAccountName(false);
    oauth.sendWorkspaceName(`Workspace ${clientSecret}`);
    const owner = await ownerOf();

    await connectWithClient(owner);
    await vi.waitFor(() =>
      expect(JSON.stringify(fakeTelegram.sent)).toContain(
        "(account Workspace [redacted])"
      )
    );

    expect(await everythingThatLeftOrStayed(owner.ownerId)).not.toContain(
      clientSecret
    );
  });

  it("removes a client secret that comes back with another kind of space", async () => {
    const spacedSecret = "operator client secret 44af";
    fakeOperatorClients.secret = operatorClientsOf(clientTestMcpCatalogId, {
      client_id: clientId,
      client_secret: spacedSecret,
    });
    oauth.acceptOnlyClient({
      clientId,
      clientSecret: spacedSecret,
      method: "client_secret_post",
    });
    oauth.sendAccountName(false);
    oauth.sendWorkspaceName(
      `Workspace ${spacedSecret.replaceAll(" ", "\u00A0")}`
    );
    const owner = await ownerOf();

    await connectWithClient(owner);
    await vi.waitFor(() =>
      expect(JSON.stringify(fakeTelegram.sent)).toContain(
        "(account Workspace [redacted])"
      )
    );

    expect(await everythingThatLeftOrStayed(owner.ownerId)).not.toContain(
      spacedSecret
    );
  });

  it("authenticates with the method that the client is registered for", async () => {
    fakeOperatorClients.secret = operatorClientsOf(clientTestMcpCatalogId, {
      client_id: clientId,
      client_secret: clientSecret,
      token_endpoint_auth_method: "client_secret_post",
    });
    oauth.acceptOnlyClient({
      clientId,
      clientSecret,
      method: "client_secret_post",
    });
    oauth.advertiseAuthMethods(["client_secret_basic", "client_secret_post"]);
    const owner = await ownerOf();

    await connectWithClient(owner);

    expect(
      oauth.tokenRequests.map((request) => request["client_secret"])
    ).toEqual([clientSecret]);
    expect(await tagOf(owner.ownerId, clientTestMcpCatalogId)).toBe("Result");
  });

  it.each([
    ["issuer", { issuer: "https://login.other.example" }],
    ["registered method", { token_endpoint_auth_method: "client_secret_post" }],
  ])(
    "removes the tokens after a change of the %s of the client",
    async (_name, change) => {
      const owner = await ownerOf();
      await connectWithClient(owner);
      fakeOperatorClients.secret = operatorClientsOf(clientTestMcpCatalogId, {
        client_id: clientId,
        client_secret: clientSecret,
        ...change,
      });

      const refused = await callOf(owner.ownerId, clientTestMcpCatalogId);

      expect(refused).toEqual({ _tag: "Failed", reason: "needs_sign_in" });
      expect(await credentialKeysStoredFor(owner.ownerId)).toEqual([
        `client:${clientTestMcpCatalogId}`,
      ]);
    }
  );

  it("removes the tokens after the Operator removes the named method", async () => {
    useClientWithMethod("client_secret_basic");
    const owner = await ownerOf();
    await connectWithClient(owner);
    useClientWithMethod();

    const refused = await callOf(owner.ownerId, clientTestMcpCatalogId);

    expect(refused).toEqual({ _tag: "Failed", reason: "needs_sign_in" });
  });

  it("exchanges no code after the Operator removes the named method", async () => {
    useClientWithMethod("client_secret_basic");
    const owner = await ownerOf();
    const state = await startWithClient(owner);
    useClientWithMethod();

    const callback = await goodCallback(state);

    expect(callback.status).toBe(502);
    expect(oauth.tokenRequests).toEqual([]);
  });

  it("sends no client authentication for a client with no secret", async () => {
    fakeOperatorClients.secret = operatorClientsOf(clientTestMcpCatalogId, {
      client_id: clientId,
    });
    oauth.acceptOnlyClient({ clientId, method: "none" });
    const owner = await ownerOf();

    await connectWithClient(owner);

    expect(
      oauth.tokenRequests.map((request) => request["client_secret"])
    ).toEqual([undefined]);
    expect(await tagOf(owner.ownerId, clientTestMcpCatalogId)).toBe("Result");
  });

  it.each([
    [
      "supports no secret method of the hub",
      () => {
        oauth.advertiseAuthMethods(["private_key_jwt"]);
      },
    ],
    [
      "has no client from the Operator",
      () => {
        fakeOperatorClients.secret = undefined;
      },
    ],
    [
      "has a client of another authorization server",
      () => {
        fakeOperatorClients.secret = operatorClientsOf(clientTestMcpCatalogId, {
          client_id: clientId,
          client_secret: clientSecret,
          issuer: "https://login.other.example",
        });
      },
    ],
    [
      "has a client registered for a method that the server does not support",
      () => {
        oauth.advertiseAuthMethods(["client_secret_basic"]);
        fakeOperatorClients.secret = operatorClientsOf(clientTestMcpCatalogId, {
          client_id: clientId,
          client_secret: clientSecret,
          token_endpoint_auth_method: "client_secret_post",
        });
      },
    ],
    [
      "has an unreadable clients secret",
      () => {
        fakeOperatorClients.secret = `{"${clientTestMcpCatalogId}": {"clientId": "${clientId}"}}`;
      },
    ],
  ])("starts nothing when the sign-in %s", async (_name, arrange) => {
    arrange();
    const owner = await ownerOf();

    const consent = await getConsent(await owner.login(clientTestMcpCatalogId));
    const started = await postConsent(
      await owner.login(clientTestMcpCatalogId)
    );

    expect(consent.status).toBe(502);
    expect(started.status).toBe(502);
    expect(await authorizationUrlOf(started)).toBeUndefined();
    expect(await pendingOAuthCountOf(owner.ownerId)).toBe(0);
    expect(oauth.registrations).toEqual([]);
  });

  it("removes the tokens and asks for a new sign-in after a change of the client", async () => {
    const owner = await ownerOf();
    await connectWithClient(owner);
    const rotated = `${clientSecret}-rotated`;
    fakeOperatorClients.secret = operatorClientsOf(clientTestMcpCatalogId, {
      client_id: clientId,
      client_secret: rotated,
    });
    oauth.acceptOnlyClient({
      clientId,
      clientSecret: rotated,
      method: "client_secret_basic",
    });

    const refused = await callOf(owner.ownerId, clientTestMcpCatalogId);
    const keys = await credentialKeysStoredFor(owner.ownerId);
    const states = await statesOf(owner.ownerId);
    await connectWithClient(owner);

    expect(refused).toEqual({ _tag: "Failed", reason: "needs_sign_in" });
    expect(keys).toEqual([`client:${clientTestMcpCatalogId}`]);
    expect(states).toEqual([
      expect.objectContaining({ state: "needs_sign_in" }),
    ]);
    expect(await tagOf(owner.ownerId, clientTestMcpCatalogId)).toBe("Result");
  });

  it.each([
    ["is missing", undefined],
    ["is unreadable", "not json"],
  ])(
    "keeps the tokens while the client that the profile needs %s",
    async (_name, secret) => {
      const owner = await ownerOf();
      await connectWithClient(owner);
      const configured = fakeOperatorClients.secret;
      fakeOperatorClients.secret = secret;

      const refused = await callOf(owner.ownerId, clientTestMcpCatalogId);
      const keys = await credentialKeysStoredFor(owner.ownerId);
      fakeOperatorClients.secret = configured;

      expect(refused._tag).toBe("Failed");
      expect(keys).toContain(`tokens:${clientTestMcpCatalogId}`);
      expect(
        await hubOf(owner.ownerId).lastError(clientTestMcpCatalogId)
      ).toMatchObject({ reason: "operator_client_unavailable" });
      expect(await tagOf(owner.ownerId, clientTestMcpCatalogId)).toBe("Result");
    }
  );

  it("exchanges no code when the client changed during the sign-in", async () => {
    const owner = await ownerOf();
    const state = await startWithClient(owner);
    changeClient();

    const callback = await goodCallback(state);

    expect(callback.status).toBe(502);
    expect(oauth.tokenRequests).toEqual([]);
    expect(await credentialKeysStoredFor(owner.ownerId)).toEqual([]);
    expect(await statesOf(owner.ownerId)).toEqual([
      expect.objectContaining({ state: "failed" }),
    ]);
  });

  it("deletes the tokens when the client changed before a replay", async () => {
    const owner = await ownerOf();
    const state = await startWithClient(owner);
    fakeMcpServer.beUnavailable(true);
    await goodCallback(state);
    fakeMcpServer.beUnavailable(false);
    changeClient();

    const replayed = await goodCallback(state);

    expect(replayed.status).toBe(502);
    expect(await credentialKeysStoredFor(owner.ownerId)).toEqual([
      `client:${clientTestMcpCatalogId}`,
    ]);
    expect(await statesOf(owner.ownerId)).toEqual([
      expect.objectContaining({ state: "failed" }),
    ]);
  });

  it.each([
    ["is missing", undefined],
    ["is unreadable", "not json"],
  ])(
    "sends no token at an Operator add while the client %s",
    async (_name, secret) => {
      const owner = await ownerOf();
      await connectWithClient(owner);
      await abortAllDurableObjects();
      const configured = fakeOperatorClients.secret;
      fakeOperatorClients.secret = secret;
      const { requests } = fakeMcpServer;

      const added = await hubOf(owner.ownerId).addConnection(
        clientTestMcpCatalogId,
        defaultBehaviorConfig.mcpConnectTimeoutMillis
      );
      const requestsOfAdd = fakeMcpServer.requests - requests;
      const states = await statesOf(owner.ownerId);
      fakeOperatorClients.secret = configured;

      expect(added).toEqual({ outcome: "failed" });
      expect(requestsOfAdd).toBe(0);
      expect(states).toEqual([expect.objectContaining({ state: "ready" })]);
      expect(await tagOf(owner.ownerId, clientTestMcpCatalogId)).toBe("Result");
    }
  );

  it("replaces a discovered client when the Operator adds a client for the profile", async () => {
    fakeOperatorClients.secret = undefined;
    const owner = await ownerOf();
    const started = await postConsent(await owner.login(testMcpCatalogId));
    const authorization = await startedAuthorizationOf(started);
    await goodCallback(authorization.searchParams.get("state") ?? "");
    fakeOperatorClients.secret = "not json";
    const withUnreadableSecret = await searchOf(owner.ownerId);

    fakeOperatorClients.secret = operatorClientsOf(testMcpCatalogId, {
      client_id: clientId,
    });

    expect(withUnreadableSecret._tag).toBe("Result");
    expect(await searchOf(owner.ownerId)).toEqual({
      _tag: "Failed",
      reason: "needs_sign_in",
    });
  });
});

describe("an API key", () => {
  beforeEach(() => {
    fakeMcpServer.requireApiKey(apiKey);
  });

  it("asks for the key on the consent page and starts nothing on a GET", async () => {
    const owner = await ownerOf();
    const { requests } = fakeMcpServer;

    const response = await getConsent(
      await owner.login(apiKeyTestMcpCatalogId)
    );
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(html).toContain('type="password" name="api_key"');
    expect(html).toContain("https://mcp.test.example");
    expect(fakeMcpServer.requests).toBe(requests);
    expect(await statesOf(owner.ownerId)).toEqual([]);
    expect(await credentialKeysStoredFor(owner.ownerId)).toEqual([]);
  });

  it("connects, sends the key on each request, and gives it back nowhere", async () => {
    const logs = consoleLines();
    const owner = await ownerOf();

    const html = await connectWithApiKey(owner, `  ${apiKey}\n`);
    const outcome = await callOf(owner.ownerId, apiKeyTestMcpCatalogId);
    await vi.waitFor(() =>
      expect(JSON.stringify(fakeTelegram.sent)).toContain(
        "Connected API key test server"
      )
    );

    expect(html).toContain("Connected API key test server");
    expect(outcome._tag).toBe("Result");
    expect(logs.join("\n")).toContain("MCP call");
    expect(new Set(fakeMcpServer.authorizations)).toEqual(
      new Set([`Bearer ${apiKey}`])
    );
    expect(await credentialKeysStoredFor(owner.ownerId)).toEqual([
      `api-key:${apiKeyTestMcpCatalogId}`,
    ]);
    for (const text of [
      html,
      JSON.stringify(outcome),
      await everythingThatLeftOrStayed(owner.ownerId),
      logs.join("\n"),
    ]) {
      expect(text).not.toContain(apiKey);
    }
  });

  it("removes a key that the server echoes from tool definitions and results", async () => {
    fakeMcpServer.echoAuthorization(true);
    const owner = await ownerOf();

    await connectWithApiKey(owner);
    const outcome = await callOf(
      owner.ownerId,
      apiKeyTestMcpCatalogId,
      await storedSearchFingerprintOf(owner.ownerId, apiKeyTestMcpCatalogId)
    );

    expect(outcome).toMatchObject({
      _tag: "Result",
      text: "Called with Bearer [redacted]",
    });
    const stored = await everythingStoredFor(owner.ownerId);
    expect(stored).toContain("Called with Bearer [redacted]");
    expect(stored).not.toContain(apiKey);
  });

  it("keeps the state and the values of a service question exact, removes the key from the shown text, and refuses a question that sends the key back", async () => {
    fakeMcpServer.speakModernEra(true);
    fakeMcpServer.answerWith(questionWith("ALLOW_ONCE"));
    const owner = await ownerOf();
    await connectWithApiKey(owner);
    const fingerprint = await storedSearchFingerprintOf(
      owner.ownerId,
      apiKeyTestMcpCatalogId
    );

    const asked = await callOf(
      owner.ownerId,
      apiKeyTestMcpCatalogId,
      fingerprint
    );

    expect(asked).toMatchObject({
      _tag: "InputRequired",
      requestState: "state-1",
      form: {
        message: "Allow [redacted]?",
        choices: [{ value: "ALLOW_ONCE", label: "Allow" }],
      },
    });

    fakeMcpServer.answerWith(questionWith(apiKey));
    const keyInValue = await callOf(
      owner.ownerId,
      apiKeyTestMcpCatalogId,
      fingerprint
    );
    fakeMcpServer.answerWith(questionWith("ALLOW_ONCE", `state-${apiKey}`));
    const keyInState = await callOf(
      owner.ownerId,
      apiKeyTestMcpCatalogId,
      fingerprint
    );

    fakeMcpServer.answerWith(
      questionWith("ALLOW_ONCE", "state-1", `Allow ${apiKey}`)
    );
    const keyInLabel = await callOf(
      owner.ownerId,
      apiKeyTestMcpCatalogId,
      fingerprint
    );

    expect([keyInValue, keyInState, keyInLabel]).toEqual([
      { _tag: "Failed", reason: "input_unsupported" },
      { _tag: "Failed", reason: "input_unsupported" },
      { _tag: "Failed", reason: "input_unsupported" },
    ]);
  });

  it("opens the sealed key only for its Owner and its Connection", async () => {
    const owner = await ownerOf();
    await connectWithApiKey(owner);
    const keyring = await parseSealKeyring(env.MCP_SEALING_KEYS);

    await runInDurableObject(
      hubOf(owner.ownerId),
      async (_instance, { storage }) => {
        const own = new SealedCredentials(storage, keyring, owner.ownerId);
        const stranger = new SealedCredentials(storage, keyring, "stranger");
        const record = await storage.get<string>(
          `api-key:${apiKeyTestMcpCatalogId}`
        );
        await storage.put(`api-key:${testMcpCatalogId}`, record);

        await expect(own.apiKey(apiKeyTestMcpCatalogId)).resolves.toEqual({
          api_key: apiKey,
          server_origin: "https://mcp.test.example",
        });
        await expect(stranger.apiKey(apiKeyTestMcpCatalogId)).rejects.toThrow(
          "cannot be opened"
        );
        await expect(own.apiKey(testMcpCatalogId)).rejects.toThrow(
          "cannot be opened"
        );
        await expect(
          open(
            keyring,
            record ?? "",
            sealingContextOf(owner.ownerId, apiKeyTestMcpCatalogId, "api-key")
          )
        ).rejects.toThrow("cannot be opened");
      }
    );
  });

  it.each([
    ["is empty", "   "],
    ["has a space", "two words"],
    ["has a line break", "line\r\nbreak"],
    ["is too long", "k".repeat(4097)],
  ])("refuses a key that %s and keeps the login", async (_name, key) => {
    const owner = await ownerOf();
    const login = await owner.login(apiKeyTestMcpCatalogId);

    const refused = await submitApiKey(login, key);
    const keys = await credentialKeysStoredFor(owner.ownerId);
    const retried = await submitApiKey(login, apiKey);

    expect(refused.status).toBe(400);
    expect(keys).toEqual([]);
    expect(retried.status).toBe(200);
  });

  it("keeps no key that the server refuses", async () => {
    const owner = await ownerOf();
    const wrongKey = "owner-api-key-wrong-0a11";

    const response = await submitApiKey(
      await owner.login(apiKeyTestMcpCatalogId),
      wrongKey
    );
    const html = await response.text();

    expect(response.status).toBe(502);
    expect(html).not.toContain(wrongKey);
    expect(await credentialKeysStoredFor(owner.ownerId)).toEqual([]);
    expect(await statesOf(owner.ownerId)).toEqual([
      expect.objectContaining({ state: "failed" }),
    ]);
  });

  it("removes a key that the server stops accepting and takes the next one", async () => {
    const owner = await ownerOf();
    await connectWithApiKey(owner);
    await callOf(owner.ownerId, apiKeyTestMcpCatalogId);
    fakeMcpServer.requireApiKey(nextApiKey);

    const refused = await callOf(owner.ownerId, apiKeyTestMcpCatalogId);
    const keys = await credentialKeysStoredFor(owner.ownerId);
    fakeMcpServer.authorizations.length = 0;
    await connectWithApiKey(owner, nextApiKey);
    const accepted = await callOf(owner.ownerId, apiKeyTestMcpCatalogId);

    expect(refused).toEqual({ _tag: "Failed", reason: "needs_sign_in" });
    expect(keys).toEqual([]);
    expect(accepted._tag).toBe("Result");
    expect(new Set(fakeMcpServer.authorizations)).toEqual(
      new Set([`Bearer ${nextApiKey}`])
    );
  });

  it("deletes the key at a disconnect", async () => {
    const owner = await ownerOf();
    await connectWithApiKey(owner);

    const disconnected = await hubOf(owner.ownerId).disconnect(
      apiKeyTestMcpCatalogId
    );

    expect(disconnected).toMatchObject({ revocation: "not_attempted" });
    expect(await credentialKeysStoredFor(owner.ownerId)).toEqual([]);
    expect(await tagOf(owner.ownerId, apiKeyTestMcpCatalogId)).toBe("Failed");
  });

  it("takes a login only once and leaves a ready Connection as it is", async () => {
    const owner = await ownerOf();
    const login = await owner.login(apiKeyTestMcpCatalogId);
    fakeMcpServer.requireApiKey(nextApiKey);
    await submitApiKey(login, apiKey);

    const replayed = await submitApiKey(login, nextApiKey);
    await connectWithApiKey(owner, nextApiKey);
    const again = await submitApiKey(
      await owner.login(apiKeyTestMcpCatalogId),
      apiKey
    );

    expect(replayed.status).toBe(403);
    const againHtml = await again.text();

    expect(againHtml).toContain("already connected");
    expect(await tagOf(owner.ownerId, apiKeyTestMcpCatalogId)).toBe("Result");
  });

  it("takes no key for an OAuth profile and no OAuth start for a key profile", async () => {
    const owner = await ownerOf();

    const keyForOAuth = await submitApiKey(
      await owner.login(testMcpCatalogId),
      apiKey
    );
    const oauthForKey = await postConsent(
      await owner.login(apiKeyTestMcpCatalogId)
    );

    expect(keyForOAuth.status).toBe(502);
    expect(oauthForKey.status).toBe(502);
    expect(await credentialKeysStoredFor(owner.ownerId)).toEqual([]);
    expect(await pendingOAuthCountOf(owner.ownerId)).toBe(0);
  });

  it("tells the model to send the Owner to the page, never to the chat", async () => {
    const owner = await ownerOf();
    scriptModel([
      {
        callTool: connectMcpServerToolName,
        input: { connection: apiKeyTestMcpCatalogId },
      },
      { say: "Tap the button below." },
    ]);

    await telegramWebhook(
      textUpdate({ fromUserId: owner.telegramUserId, text: "connect it" })
    );
    await vi.waitFor(() =>
      expect(JSON.stringify(fakeModel.doGenerateCalls)).toContain(
        "never in the chat"
      )
    );
  });
});

const deployWithServerUrl = async (url: string) => {
  fakeCatalogServer.url = url;
  await abortAllDurableObjects();
};

const connectWithOAuth = async ({ login }: TestOwner) => {
  const started = await postConsent(await login(testMcpCatalogId));
  const callback = await approvedCallback(
    await startedAuthorizationOf(started)
  );
  expect(callback.status).toBe(200);
};

const storeTokensWithNoOrigin = async (ownerId: string) => {
  const keyring = await parseSealKeyring(env.MCP_SEALING_KEYS);
  await runInDurableObject(hubOf(ownerId), async (_instance, { storage }) => {
    const credentials = new SealedCredentials(storage, keyring, ownerId);
    const tokens = await credentials.tokens(testMcpCatalogId);
    if (tokens === undefined) {
      throw new Error("The hub holds no tokens");
    }
    await storage.delete(`tokens:${testMcpCatalogId}`);
    await credentials.saveTokens(testMcpCatalogId, tokens);
  });
};

const storeApiKeyWithNoOrigin = async (ownerId: string) => {
  const keyring = await parseSealKeyring(env.MCP_SEALING_KEYS);
  const sealed = await seal(
    keyring,
    apiKey,
    sealingContextOf(ownerId, apiKeyTestMcpCatalogId, "api-key")
  );
  await runInDurableObject(hubOf(ownerId), async (_instance, { storage }) => {
    await storage.put(`api-key:${apiKeyTestMcpCatalogId}`, sealed);
  });
};

const forgetOriginOfPendingSignIn = (ownerId: string) =>
  runInDurableObject(hubOf(ownerId), async (_instance, { storage }) => {
    const pending = await storage.list<Record<string, unknown>>({
      prefix: "oauth:",
    });
    await Promise.all(
      [...pending].map(([key, { serverOrigin: _origin, ...record }]) =>
        storage.put(key, record)
      )
    );
  });

const expireStoredTokens = async (ownerId: string) => {
  const keyring = await parseSealKeyring(env.MCP_SEALING_KEYS);
  await runInDurableObject(hubOf(ownerId), async (_instance, { storage }) => {
    const credentials = new SealedCredentials(storage, keyring, ownerId);
    const tokens = await credentials.tokens(testMcpCatalogId);
    if (tokens === undefined) {
      throw new Error("The hub holds no tokens");
    }
    await credentials.saveTokens(testMcpCatalogId, {
      ...tokens,
      expires_in: 1,
    });
  });
};

const storedSignIns = [
  {
    credential: "token",
    catalogId: testMcpCatalogId,
    connect: connectWithOAuth,
    beforeTheChange: () => Promise.resolve(),
    storeWithNoOrigin: storeTokensWithNoOrigin,
    keptKeys: [`client:${testMcpCatalogId}`],
  },
  {
    credential: "expired token",
    catalogId: testMcpCatalogId,
    connect: connectWithOAuth,
    beforeTheChange: expireStoredTokens,
    storeWithNoOrigin: async (ownerId: string) => {
      await storeTokensWithNoOrigin(ownerId);
      await expireStoredTokens(ownerId);
    },
    keptKeys: [`client:${testMcpCatalogId}`],
  },
  {
    credential: "API key",
    catalogId: apiKeyTestMcpCatalogId,
    connect: async (owner: TestOwner) => {
      fakeMcpServer.requireApiKey(apiKey);
      await connectWithApiKey(owner);
    },
    beforeTheChange: () => Promise.resolve(),
    storeWithNoOrigin: storeApiKeyWithNoOrigin,
    keptKeys: [],
  },
];

describe("a changed server URL", () => {
  const movedServerUrl = "https://moved.test.example/mcp";

  it.each(storedSignIns)(
    "sends no stored $credential to a new origin and asks for a new sign-in",
    async ({ catalogId, connect, beforeTheChange, keptKeys }) => {
      const owner = await ownerOf();
      await connect(owner);
      await beforeTheChange(owner.ownerId);
      await deployWithServerUrl(movedServerUrl);
      const { requests } = fakeMcpServer;

      const refused = await callOf(owner.ownerId, catalogId);

      expect(refused).toEqual({ _tag: "Failed", reason: "needs_sign_in" });
      expect(fakeMcpServer.requests).toBe(requests);
      expect(await credentialKeysStoredFor(owner.ownerId)).toEqual(keptKeys);
      expect(await statesOf(owner.ownerId)).toEqual([
        expect.objectContaining({ state: "needs_sign_in" }),
      ]);
      expect(await hubOf(owner.ownerId).lastError(catalogId)).toMatchObject({
        reason: "sign_in_changed",
      });

      await connect(owner);

      expect(await tagOf(owner.ownerId, catalogId)).toBe("Result");
    }
  );

  it.each(storedSignIns)(
    "sends no stored $credential that records no origin",
    async ({ catalogId, connect, storeWithNoOrigin, keptKeys }) => {
      const owner = await ownerOf();
      await connect(owner);
      await storeWithNoOrigin(owner.ownerId);
      await abortAllDurableObjects();
      const { requests } = fakeMcpServer;

      const refused = await callOf(owner.ownerId, catalogId);

      expect(refused).toEqual({ _tag: "Failed", reason: "needs_sign_in" });
      expect(fakeMcpServer.requests).toBe(requests);
      expect(await credentialKeysStoredFor(owner.ownerId)).toEqual(keptKeys);
    }
  );

  it.each(storedSignIns)(
    "keeps the stored $credential when the origin stays the same",
    async ({ catalogId, connect, beforeTheChange }) => {
      const owner = await ownerOf();
      await connect(owner);
      await beforeTheChange(owner.ownerId);
      await deployWithServerUrl("https://MCP.test.example:443/v2/mcp");

      expect(await tagOf(owner.ownerId, catalogId)).toBe("Result");
    }
  );

  it.each([
    [
      "started for another origin",
      () => Promise.resolve(),
      () => deployWithServerUrl(movedServerUrl),
    ],
    [
      "records no origin",
      forgetOriginOfPendingSignIn,
      () => abortAllDurableObjects(),
    ],
  ])(
    "exchanges no code of a sign-in that %s",
    async (_name, changeRecord, deploy) => {
      const owner = await ownerOf();
      const started = await postConsent(await owner.login(testMcpCatalogId));
      const authorization = await startedAuthorizationOf(started);
      await changeRecord(owner.ownerId);
      await deploy();
      const { requests } = fakeMcpServer;

      const callback = await goodCallback(
        authorization.searchParams.get("state") ?? ""
      );

      expect(callback.status).toBe(502);
      expect(fakeMcpServer.requests).toBe(requests);
      expect(await credentialKeysStoredFor(owner.ownerId)).toEqual([]);
      expect(await statesOf(owner.ownerId)).toEqual([
        expect.objectContaining({ state: "failed" }),
      ]);
    }
  );
});
