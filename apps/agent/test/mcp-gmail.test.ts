import { env } from "cloudflare:test";
import { DateTime, Schema } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeGmailInbox } from "../control/mcp-flow/fake-gmail-inbox.ts";
import type { FakeMail } from "../control/mcp-flow/fake-gmail-inbox.ts";
import { createFakeGmailMailbox } from "../control/mcp-flow/fake-gmail.ts";
import { labEdgeRoutes } from "../src/edge/lab-edge-routes.ts";
import { ListNewestTracesResponseSchema } from "../src/edge/operator-contract.ts";
import { edgeRoutes } from "../src/edge/routes.ts";
import { firstLookPromise } from "../src/first-look/first-look-text.ts";
import { connectionsToolName } from "../src/mcp/connections-tool-names.ts";
import { connectButtonFailedText } from "../src/personal-agent/connect-buttons.ts";
import {
  fakeMcpServer,
  fakeTelegram,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import {
  accountAddress,
  connectedGmailOwner,
  gmailCall,
  gmailCatalogId as catalogId,
  loginForGmail,
  sentTexts,
  setUpGmailClient,
} from "./gmail-connection.ts";
import { logTextOf } from "./log-text.ts";
import { approvalsOf, press } from "./mcp-approval-flow.ts";
import type { ApprovalRow } from "./mcp-approval-flow.ts";
import { authorizationUrlOf, postConsent } from "./mcp-connect-requests.ts";
import {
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

const dataNotice =
  "Before you connect Gmail: when I read your mail, I send the text to the AI model that writes my answers. My debug records keep the text for 30 days. The person who runs this Billy has no view that shows it.";

const askToConnect = async (telegramUserId: number) => {
  scriptModel([
    {
      callTool: connectionsToolName,
      input: { op: "connect", connection: catalogId },
    },
    { say: "Tap the button below." },
  ]);
  await telegramWebhook(
    textUpdate({ fromUserId: telegramUserId, text: "connect my Gmail" })
  );
};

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
        `Connect Gmail\n${firstLookPromise}`,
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

  it("asks Google for the mail scope and the address", async () => {
    const { ownerId, authorization } = await connectedGmailOwner();

    expect(authorization.searchParams.get("scope")).toBe(
      "openid email https://www.googleapis.com/auth/gmail.modify"
    );
    expect(await statesOf(ownerId)).toEqual([{ catalogId, state: "ready" }]);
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

const pathsWithContent: ReadonlySet<string> = new Set(
  labEdgeRoutes.map(({ path }) => path)
);

const operatorViewsWithNoContent = () =>
  edgeRoutes.flatMap(({ method, path }) =>
    method === "GET" &&
    path.startsWith("/operator/") &&
    !pathsWithContent.has(path)
      ? [path]
      : []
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

describe("the Operator views with no content after mail was read", () => {
  it("show no text, subject, or address of a mail, and no part of a send card", async () => {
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
    const card = await vi.waitFor(async () => {
      const [approval] = await approvalsOf(ownerId);
      expect(approval).toMatchObject({ state: "pending" });
      expect(approval?.channel_message_id).toBeTruthy();
      return approval as ApprovalRow;
    });
    expect(sentTexts().at(-1)).toContain(sentinels.body);
    await press(
      telegramUserId,
      `choose0:${card.pending_approval_id}`,
      Number(card.channel_message_id)
    );
    await vi.waitFor(() =>
      expect(mailbox.sent).toMatchObject([{ body: sentinels.body }])
    );

    const since = DateTime.formatIso(
      DateTime.subtract(DateTime.nowUnsafe(), { hours: 1 })
    );
    const newest = await viewTextOf("/operator/traces/newest", {
      ownerId,
      last: "5",
    });
    const queries: Readonly<Record<string, Record<string, string>>> = {
      "/operator/claim": {},
      "/operator/invites": {},
      "/operator/owners": {},
      "/operator/running-version": {},
      "/operator/devices": { ownerId },
      "/operator/failures": { ownerId, since },
      "/operator/query-misses": { ownerId },
      "/operator/goals-report": { ownerId, release: since },
      "/operator/deliveries": { ownerId, message: "1059" },
      "/operator/traces": { ownerId, trace: String(newestTraceIdOf(newest)) },
      "/operator/traces/newest": { ownerId, last: "5" },
      "/operator/cost-limits": { ownerId },
      "/operator/wake-reasons": { ownerId, day: since.slice(0, 10) },
    };
    expect(Object.keys(queries).toSorted()).toEqual(
      operatorViewsWithNoContent().toSorted()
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
    expect(shown).not.toContain(accountAddress);
    expect(fakeMcpServer.calls.map(({ tool }) => tool)).toEqual([
      "search_threads",
      "get_thread",
      "get_message",
      "send_message",
      "send_message",
    ]);
  });
});
