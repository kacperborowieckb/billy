import { Console, Effect } from "effect";

import type { FlowObservation } from "../../mcp-flow/flow-contract.ts";
import { fakeOAuthSecrets } from "../fake-oauth-server.ts";
import { flowCheck } from "./flow-checks.ts";
import { flowSignInSecrets } from "./flow-sign-in-secrets.ts";

type JournalEntry = FlowObservation["journal"][number];

const shownTags = /^(?:Mcp|Approval|AutoReviewed)/u;

const lineOf = ({ _tag, eventId: _eventId, ...fields }: JournalEntry) =>
  `${String(_tag)} ${JSON.stringify(fields)}`;

const expectedLines = [
  'McpConnectionAdded {"catalogId":"notion"}',
  'McpToolCalled {"catalogId":"notion","tool":"notion-search","riskClass":"read","status":"done"}',
  'McpToolCalled {"catalogId":"notion","tool":"notion-fetch","riskClass":"read","status":"done"}',
  'AutoReviewed {"toolName":"call_mcp_tool","answer":"allow"}',
  'McpToolCalled {"catalogId":"notion","tool":"notion-create-pages","riskClass":"change","status":"done"}',
  'AutoReviewed {"toolName":"call_mcp_tool","answer":"allow"}',
  'McpToolCalled {"catalogId":"notion","tool":"notion-update-page","riskClass":"change","status":"done"}',
  "ApprovalPending",
  '"answer":"approve"',
  'McpToolCalled {"catalogId":"notion","tool":"notion-update-page","riskClass":"needsApproval","status":"done"}',
  '"result":"executed"',
  'AutoReviewed {"toolName":"call_mcp_tool","answer":"allow"}',
  'McpToolCalled {"catalogId":"notion","tool":"notion-update-page","riskClass":"change","status":"done"}',
  "ApprovalPending",
  '"answer":"reject"',
  'McpToolCalled {"catalogId":"notion","tool":"notion-fetch","riskClass":"read","status":"done"}',
  "ApprovalPending",
  'McpToolCalled {"catalogId":"notion","tool":"notion-delete-pages","riskClass":"needsApproval","status":"done"}',
  'McpToolCalled {"catalogId":"notion","tool":"notion-get-version-changes","riskClass":"read","status":"done"}',
  "ApprovalPending",
  '"answer":"reject"',
  'McpToolDefinitionChanged {"catalogId":"notion","tool":"notion-search"}',
  'McpToolCalled {"catalogId":"notion","tool":"notion-search","riskClass":"read","status":"failed"}',
  "ApprovalPending",
  '"answer":"approve"',
  'McpToolDefinitionChanged {"catalogId":"notion","tool":"notion-create-comment"}',
  'McpToolCalled {"catalogId":"notion","tool":"notion-create-comment","riskClass":"needsApproval","status":"failed"}',
  '"result":"failed"',
  'McpConnectionRemoved {"catalogId":"notion","revocation":"revoked"}',
  'McpConnectionAdded {"catalogId":"client_test_server"}',
  'McpConnectionAdded {"catalogId":"api_key_test_server"}',
  'McpConnectionAdded {"catalogId":"google_calendar"}',
  "ApprovalPending",
  '"answer":"reject"',
  "ApprovalPending",
  '"answer":"approve"',
  'McpToolCalled {"catalogId":"google_calendar","tool":"get_event","riskClass":"read","status":"done"}',
  '"result":"executed"',
  'McpToolCalled {"catalogId":"google_calendar","tool":"get_event","riskClass":"read","status":"done"}',
  "ApprovalPending",
  '"answer":"reject"',
  'McpToolCalled {"catalogId":"google_calendar","tool":"get_event","riskClass":"read","status":"failed"}',
  "ApprovalPending",
  '"answer":"reject"',
];

const firstMissingInOrder = (
  lines: readonly string[],
  expected: readonly string[]
) => {
  const remaining = [...expected];
  for (const line of lines) {
    if (remaining[0] !== undefined && line.includes(remaining[0])) {
      remaining.shift();
    }
  }
  return remaining[0];
};

export const checkFlowJournal = Effect.fnUntraced(function* checkJournal(
  observation: FlowObservation,
  seenTexts: readonly string[]
) {
  const lines = observation.journal
    .filter(({ _tag }) => shownTags.test(String(_tag)))
    .map(lineOf);
  yield* Console.log(
    [
      `Journal (${observation.journal.length} entries, MCP, Approval, and Auto-review entries shown):`,
      ...lines.map((line) => `  ${line}`),
    ].join("\n")
  );
  const missing = firstMissingInOrder(lines, expectedLines);
  yield* flowCheck(
    "Journal entries",
    missing === undefined,
    `no entry in order with ${missing ?? ""}`
  );
  const everything = [JSON.stringify(observation.journal), ...seenTexts].join(
    "\n"
  );
  const leaked = [fakeOAuthSecrets, flowSignInSecrets]
    .flatMap((secrets) => Object.entries(secrets))
    .filter(([, value]) => everything.includes(value))
    .map(([name]) => name);
  yield* flowCheck(
    "secrets",
    leaked.length === 0,
    `found ${leaked.join(", ")} in the Journal or in the chat`
  );
  yield* Console.log(
    "No OAuth token, code, client secret, or API key is in the Journal or in the chat."
  );
});
