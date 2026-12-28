import { Console, Effect } from "effect";

import type { McpCatalogEntry } from "../../src/mcp/mcp-catalog.ts";
import { apiKeyTestMcpCatalogId } from "../../src/mcp/mcp-test-catalog.ts";
import { flowCheck } from "./flow-checks.ts";
import { expectFirstLook } from "./flow-first-look.ts";
import type { FlowOwner } from "./flow-owner.ts";
import {
  flowApiKey,
  flowOperatorClient,
  flowSignInSecrets,
  flowTestServerUrl,
} from "./flow-sign-in-secrets.ts";
import {
  approveAtAuthorizationServer,
  continueLinkPattern,
  edgeRequest,
  flowLoginOf,
} from "./flow-sign-in.ts";
import type { SignInOptions } from "./flow-sign-in.ts";

export interface SignInMethodRun extends SignInOptions {
  readonly owner: FlowOwner;
}

const serverOrigin = new URL(flowTestServerUrl).origin;

const loginFor = Effect.fnUntraced(function* loginFor(
  run: SignInMethodRun,
  catalogId: string
) {
  const login = yield* flowLoginOf(run, catalogId);
  login.set("c", catalogId);
  return login;
});

const consentOf = Effect.fnUntraced(function* consentOf(
  { workerUrl, buttonUrl }: SignInMethodRun,
  login: URLSearchParams,
  expected: readonly string[]
) {
  const consent = yield* edgeRequest(
    new URL(`${buttonUrl.pathname}?${login}`, workerUrl)
  );
  yield* flowCheck(
    "consent page",
    consent.status === 200 &&
      expected.every((text) => consent.body.includes(text)) &&
      Object.values(flowSignInSecrets).every(
        (secret) => !consent.body.includes(secret)
      ),
    `${consent.status} ${consent.body}`
  );
});

const expectConnected = Effect.fnUntraced(function* expectConnected(
  { owner }: SignInMethodRun,
  serverName: string
) {
  const message = yield* owner.nextMessage("connected message");
  yield* flowCheck(
    "connected message",
    message.text.includes(`Connected ${serverName}`),
    `the message does not contain "Connected ${serverName}": ${message.text}`
  );
  yield* expectFirstLook(owner);
  return message;
});

export const signInWithPreRegisteredClient = Effect.fnUntraced(
  function* signInWithPreRegisteredClient(
    run: SignInMethodRun,
    requested: McpCatalogEntry
  ) {
    const { workerUrl, buttonUrl } = run;
    const login = yield* loginFor(run, requested.catalogId);
    yield* consentOf(run, login, [
      "PreRegistered",
      new URL(requested.serverUrl).origin,
    ]);
    yield* Console.log("Edge: consent page, client mode PreRegistered");
    const started = yield* edgeRequest(new URL(buttonUrl.pathname, workerUrl), {
      method: "POST",
      body: login,
    });
    const link = continueLinkPattern.exec(started.body)?.groups?.["url"];
    const authorization = new URL(link?.replaceAll("&amp;", "&") ?? workerUrl);
    const scope = requested.authorizationRequest?.scopes?.join(" ");
    const parameters = Object.entries(
      requested.authorizationRequest?.parameters ?? {}
    );
    yield* flowCheck(
      "start of OAuth",
      authorization.searchParams.get("client_id") ===
        flowOperatorClient.clientId &&
        authorization.searchParams.get("scope") === scope &&
        parameters.every(
          ([name, value]) => authorization.searchParams.get(name) === value
        ) &&
        !started.body.includes(flowOperatorClient.clientSecret),
      `${started.status} ${started.body}`
    );
    yield* Console.log(
      `Edge: the authorization URL holds the entry scopes "${scope}" and ${new URLSearchParams(parameters)}`
    );
    const callback = yield* approveAtAuthorizationServer(
      workerUrl,
      authorization
    );
    yield* flowCheck(
      "OAuth callback",
      callback.status === 200,
      `${callback.status} ${callback.body}`
    );
    const connected = yield* expectConnected(run, requested.displayName);
    yield* Console.log(
      "The fake server accepts only the Operator client with client_secret_basic, and the Connection is ready."
    );
    return connected;
  }
);

export const signInWithApiKey = Effect.fnUntraced(function* signInWithApiKey(
  run: SignInMethodRun
) {
  const { workerUrl, buttonUrl } = run;
  const login = yield* loginFor(run, apiKeyTestMcpCatalogId);
  yield* consentOf(run, login, [
    'type="password" name="api_key"',
    serverOrigin,
  ]);
  yield* Console.log("Edge: consent page with an API key field");
  const form = new URLSearchParams(login);
  form.set("api_key", flowApiKey);
  const submitted = yield* edgeRequest(new URL(buttonUrl.pathname, workerUrl), {
    method: "POST",
    body: form,
  });
  yield* flowCheck(
    "API key",
    submitted.status === 200 && !submitted.body.includes(flowApiKey),
    `${submitted.status} ${submitted.body}`
  );
  yield* expectConnected(run, "API key test server");
  yield* Console.log(
    "The fake server accepts only the API key, and the Connection is ready."
  );
});
