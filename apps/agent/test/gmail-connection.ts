import { expect, vi } from "vitest";

import {
  fakeGmailOrigin,
  fakeGmailTools,
} from "../control/mcp-flow/fake-gmail.ts";
import { gmailCatalogEntry } from "../control/mcp-flow/gmail-profile-entry.ts";
import { fakeMcpServer, fakeOperatorClients, fakeTelegram } from "./fakes.ts";
import { mcpCallOf } from "./mcp-approval-flow.ts";
import {
  loginOf,
  postConsent,
  startedAuthorizationOf,
} from "./mcp-connect-requests.ts";
import {
  approvedCallback,
  newTelegramUserId,
  ownerWhoWroteToTheAgent,
} from "./mcp-oauth-flow.ts";

export const gmailCatalogId = gmailCatalogEntry.catalogId;

export const accountAddress = "pat.reader@example.com";

export const setUpGmailClient = () => {
  fakeOperatorClients.secret = JSON.stringify({
    [gmailCatalogId]: {
      issuer: fakeGmailOrigin,
      client_id: "gmail-client-1059",
      client_secret: "gmail-client-secret-1059",
    },
  });
};

export const loginForGmail = async (
  telegramUserId: number,
  ownerId: string
) => {
  const login = await loginOf(telegramUserId, ownerId);
  login.set("c", gmailCatalogId);
  return login;
};

export const sentTexts = () => fakeTelegram.sent.map(({ body }) => body.text);

export const useGmailServer = () => {
  setUpGmailClient();
  fakeMcpServer.speakModernEra(true);
  fakeMcpServer.useTools(fakeGmailTools);
};

export const connectedGmailOwner = async () => {
  useGmailServer();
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

export const gmailCall = (tool: string, args: Record<string, unknown>) =>
  mcpCallOf(gmailCatalogId, tool, args);
