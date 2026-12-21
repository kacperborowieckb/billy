import { env } from "cloudflare:test";
import { DateTime, Schema } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeGmailInbox } from "../control/mcp-flow/fake-gmail-inbox.ts";
import type { FakeMail } from "../control/mcp-flow/fake-gmail-inbox.ts";
import {
  createFakeGmailMailbox,
  fakeGmailOrigin,
  fakeGmailTools,
} from "../control/mcp-flow/fake-gmail.ts";
import { gmailCatalogEntry } from "../control/mcp-flow/gmail-profile-entry.ts";
import { ListNewestTracesResponseSchema } from "../src/edge/operator-contract.ts";
import { edgeRoutes } from "../src/edge/routes.ts";
import {
  callMcpToolToolName,
  connectMcpServerToolName,
} from "../src/mcp/mcp-tool-names.ts";
import { connectButtonFailedText } from "../src/personal-agent/connect-buttons.ts";
import {
  fakeMcpServer,
  fakeOperatorClients,
  fakeTelegram,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import { logTextOf } from "./log-text.ts";
import {
  authorizationUrlOf,
  loginOf,
  postConsent,
  startedAuthorizationOf,
} from "./mcp-connect-requests.ts";
import {
  approvedCallback,
  everythingStoredFor,
  newTelegramUserId,
  ownerWhoWroteToTheAgent,
  statesOf,
} from "./mcp-oauth-flow.ts";
import {
  sendToEdge,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";

const { catalogId } = gmailCatalogEntry;

const accountAddress = "pat.reader@example.com";

const dataNotice =
  "Before you connect Gmail: when I read your mail, I send the text to the AI model that writes my answers. My debug records keep the text for 30 days. The person who runs this Billy has no view that shows it.";

const setUpGmailClient = () => {
  fakeOperatorClients.secret = JSON.stringify({
    [catalogId]: {
      issuer: fakeGmailOrigin,
      client_id: "gmail-client-1059",
      client_secret: "gmail-client-secret-1059",
    },
  });
};

const loginForGmail = async (telegramUserId: number, ownerId: string) => {
  const login = await loginOf(telegramUserId, ownerId);
  login.set("c", catalogId);
  return login;
};

const sentTexts = () => fakeTelegram.sent.map(({ body }) => body.text);

const connectedGmailOwner = async () => {
  setUpGmailClient();
  fakeMcpServer.useTools(fakeGmailTools);
  fakeMcpServer.oauth.sendAccountName(false);
  fakeMcpServer.oauth.sendIdTokenEmail(accountAddress);
  const telegramUserId = newTelegramUserId();
  const ownerId = await ownerWhoWroteToTheAgent(telegramUserId);
  const authorization = await startedAuthorizationOf(
    await postConsent(await loginForGmail(telegramUserId, ownerId))
  );
  const callback = await approvedCallback(authorization);
  expect(callback.status).toBe(200);
  await vi.waitFor(() =>
    expect(sentTexts().at(-1)).toBe(
      `Connected Gmail (account ${accountAddress})`
    )
  );
  return { ownerId, telegramUserId, authorization };
};

const askToConnect = async (telegramUserId: number) => {
  scriptModel([
    { callTool: connectMcpServerToolName, input: { connection: catalogId } },
    { say: "Tap the button below." },
  ]);
  await telegramWebhook(
    textUpdate({ fromUserId: telegramUserId, text: "connect my Gmail" })
  );
};

const gmailCall = (tool: string, args: Record<string, unknown>) => ({
  callTool: callMcpToolToolName,
  input: { connection: catalogId, tool, arguments: args },
});

beforeEach(() => {
  resetFakes();
});

describe("a Gmail connection", () => {
  it("tells the Owner where the mail text goes before the button", async () => {
    setUpGmailClient();
    const telegramUserId = newTelegramUserId();
    await ownerWhoWroteToTheAgent(telegramUserId);

    await askToConnect(telegramUserId);

    await vi.waitFor(() =>
      expect(sentTexts().slice(1)).toEqual([
        "Tap the button below.",
        dataNotice,
        "Connect Gmail",
      ])
    );
  });

  it("sends no button when the notice does not arrive", async () => {
    setUpGmailClient();
    const telegramUserId = newTelegramUserId();
    await ownerWhoWroteToTheAgent(telegramUserId);
    fakeTelegram.refuseFromSend(3);

    await askToConnect(telegramUserId);

    await vi.waitFor(() =>
      expect(sentTexts().at(-1)).toBe(connectButtonFailedText)
    );
    expect(sentTexts()).not.toContain("Connect Gmail");
  });

  it("asks Google for the mail scope and the address, and keeps no id token", async () => {
    const { ownerId, authorization } = await connectedGmailOwner();

    expect(authorization.searchParams.get("scope")).toBe(
      "openid email https://www.googleapis.com/auth/gmail.modify"
    );
    expect(await statesOf(ownerId)).toEqual([{ catalogId, state: "ready" }]);
    expect(await everythingStoredFor(ownerId)).not.toContain("id_token");
  });

  it("starts for nobody when the sign-in secret has no Gmail client", async () => {
    const telegramUserId = newTelegramUserId();
    const ownerId = await ownerWhoWroteToTheAgent(telegramUserId);

    await askToConnect(telegramUserId);
    await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(2));
    const forged = await postConsent(
      await loginForGmail(telegramUserId, ownerId)
    );

    expect(await authorizationUrlOf(forged)).toBeUndefined();
    expect(sentTexts()).not.toContain("Connect Gmail");
    expect(await statesOf(ownerId)).toEqual([]);
  });
});

const sentinels = {
  subject: "SentinelSubject1059",
  body: "SentinelBody1059",
  address: "sentinel.sender.1059@example.net",
};

const sentinelMail: FakeMail = {
  id: "18f0a1b2c3d4ef01",
  threadId: "18f0a1b2c3d4ee01",
  from: { name: "Sentinel Sender", address: sentinels.address },
  to: [{ name: "Pat Reader", address: accountAddress }],
  date: "2026-12-15T12:00:00Z",
  subject: sentinels.subject,
  body: sentinels.body,
  labelIds: ["INBOX"],
};

const operatorViewsOf = () =>
  edgeRoutes.flatMap(({ method, path }) =>
    method === "GET" && path.startsWith("/operator/") ? [path] : []
  );

const operatorRequest = (
  path: string,
  init: { readonly method?: string; readonly body?: string } = {}
) =>
  sendToEdge(
    new Request(`https://agent.test${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${env.OPERATOR_TOKEN}` },
    })
  );

const viewTextOf = async (path: string, query: Record<string, string>) => {
  const response = await operatorRequest(
    `${path}?${new URLSearchParams(query)}`
  );
  const text = await response.text();
  expect(response.status, `${path} ${text}`).toBe(200);
  return text;
};

const newestTraceIdOf = (text: string) =>
  Schema.decodeUnknownSync(
    Schema.fromJsonString(ListNewestTracesResponseSchema)
  )(text).traces.at(-1)?.sequence;

describe("the Operator views after mail was read", () => {
  it("show no text, subject, or address of a mail, and the blocked send reaches no server", async () => {
    const lines: string[] = [];
    const log = vi.spyOn(console, "log").mockImplementation((...parts) => {
      lines.push(logTextOf(parts));
    });
    const { ownerId, telegramUserId } = await connectedGmailOwner();
    const mailbox = createFakeGmailMailbox({
      mails: [...fakeGmailInbox, sentinelMail],
    });
    fakeMcpServer.answerWith((tool, args, params) =>
      tool === "get_message"
        ? {
            isError: true,
            content: [
              { type: "text", text: Object.values(sentinels).join(",") },
            ],
          }
        : mailbox.answerTool(tool, args, params)
    );
    const answer = `${sentinels.address} wrote ${sentinels.subject}: ${sentinels.body}`;
    scriptModel([
      gmailCall("search_threads", { query: `from:${sentinels.address}` }),
      gmailCall("get_thread", { threadId: sentinelMail.threadId }),
      gmailCall("get_message", { messageId: sentinelMail.id }),
      gmailCall("send_message", {
        to: [sentinels.address],
        subject: sentinels.subject,
        body: sentinels.body,
      }),
      { say: answer },
    ]);

    await telegramWebhook(
      textUpdate({
        fromUserId: telegramUserId,
        messageId: 1059,
        text: "What did the sentinel sender write?",
      })
    );
    await vi.waitFor(() =>
      expect(sentTexts().at(-1)).toBe(
        `${answer}

Not done: change in Gmail`
      )
    );

    const since = DateTime.formatIso(
      DateTime.subtract(DateTime.nowUnsafe(), { hours: 1 })
    );
    const newest = await viewTextOf("/operator/traces/newest", {
      ownerId,
      last: "5",
    });
    const queries: Readonly<Record<string, Record<string, string>>> = {
      "/operator/invites": {},
      "/operator/owners": {},
      "/operator/devices": { ownerId },
      "/operator/failures": { ownerId, since },
      "/operator/query-misses": { ownerId },
      "/operator/goals-report": { ownerId, release: since },
      "/operator/deliveries": { ownerId, message: "1059" },
      "/operator/traces": { ownerId, trace: String(newestTraceIdOf(newest)) },
      "/operator/traces/newest": { ownerId, last: "5" },
      "/operator/cost-limits": { ownerId },
    };
    expect(Object.keys(queries).toSorted()).toEqual(
      operatorViewsOf().toSorted()
    );
    const views = await Promise.all(
      Object.entries(queries).map(([path, query]) => viewTextOf(path, query))
    );
    const refreshed = await operatorRequest(
      "/operator/mcp-connections/refresh",
      { method: "POST", body: JSON.stringify({ ownerId, catalogId }) }
    );
    const refreshedText = await refreshed.text();
    log.mockRestore();

    expect(refreshed.status, refreshedText).toBe(200);
    expect(newest).toContain("search_threads");
    const shown = [...views, refreshedText, ...lines].join("\n");
    const stored = await everythingStoredFor(ownerId);
    for (const sentinel of Object.values(sentinels)) {
      expect(stored).toContain(sentinel);
      expect(shown).not.toContain(sentinel);
    }
    expect(fakeMcpServer.calls.map(({ tool }) => tool)).toEqual([
      "search_threads",
      "get_thread",
      "get_message",
    ]);
    expect(mailbox.writes).toEqual([]);
  });
});
