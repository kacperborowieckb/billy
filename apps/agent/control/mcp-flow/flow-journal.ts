import { Console, Effect } from "effect";

import type { FlowObservation } from "../../mcp-flow/flow-contract.ts";
import { fakeOAuthSecrets } from "../fake-oauth-server.ts";
import { flowCheck } from "./flow-checks.ts";
import { flowSignInSecrets } from "./flow-sign-in-secrets.ts";

type JournalEntry = FlowObservation["journal"][number];

const shownTags = /^(?:Mcp|Approval|AutoReviewed)/u;

const lineOf = ({ _tag, eventId: _eventId, ...fields }: JournalEntry) =>
  `${String(_tag)} ${JSON.stringify(fields)}`;

export const notionJournalLines = [
  'McpConnectionAdded {"catalogId":"notion"}',
  'McpToolCalled {"catalogId":"notion","tool":"notion-search","callClass":"Read","status":"done"}',
  'McpToolCalled {"catalogId":"notion","tool":"notion-fetch","callClass":"Read","status":"done"}',
  'McpToolCalled {"catalogId":"notion","tool":"notion-create-pages","callClass":"Undoable","status":"done"}',
  'AutoReviewed {"toolName":"call_mcp_tool","job":"lasting_card","answer":"ask"}',
  "ApprovalPending",
  '"answer":"approve"',
  'McpToolCalled {"catalogId":"notion","tool":"notion-update-page","callClass":"Lasting","status":"done"}',
  '"result":"executed"',
  "ApprovalPending",
  '"answer":"approve"',
  'McpToolCalled {"catalogId":"notion","tool":"notion-update-page","callClass":"Lasting","status":"done"}',
  '"result":"executed"',
  'AutoReviewed {"toolName":"call_mcp_tool","job":"lasting_card","answer":"ask"}',
  "ApprovalPending",
  '"answer":"reject"',
  'McpToolCalled {"catalogId":"notion","tool":"notion-fetch","callClass":"Read","status":"done"}',
  "ApprovalPending",
  'McpToolCalled {"catalogId":"notion","tool":"notion-delete-pages","callClass":"Lasting","status":"done"}',
  'McpToolCalled {"catalogId":"notion","tool":"notion-get-version-changes","callClass":"Read","status":"done"}',
  "ApprovalPending",
  '"answer":"reject"',
  'McpToolDefinitionChanged {"catalogId":"notion","tool":"notion-search"}',
  'McpToolCalled {"catalogId":"notion","tool":"notion-search","callClass":"Read","status":"done"}',
  "ApprovalPending",
  '"answer":"approve"',
  'McpToolDefinitionChanged {"catalogId":"notion","tool":"notion-create-comment"}',
  'McpToolCalled {"catalogId":"notion","tool":"notion-create-comment","callClass":"Lasting","status":"failed"}',
  '"result":"failed"',
  'McpConnectionRemoved {"catalogId":"notion","revocation":"revoked"}',
];

export const signInJournalLines = [
  'McpConnectionAdded {"catalogId":"client_test_server"}',
  'McpConnectionAdded {"catalogId":"api_key_test_server"}',
];

export const calendarJournalLines = [
  'McpConnectionAdded {"catalogId":"google_calendar"}',
  'McpToolCalled {"catalogId":"google_calendar","tool":"get_event","callClass":"Read","status":"done"}',
  "ApprovalPending",
  '"answer":"reject"',
  'McpToolCalled {"catalogId":"google_calendar","tool":"get_event","callClass":"Read","status":"done"}',
  'McpToolCalled {"catalogId":"google_calendar","tool":"get_event","callClass":"Read","status":"failed"}',
  "ApprovalPending",
  '"answer":"reject"',
];

export const gmailJournalLines = [
  'McpConnectionAdded {"catalogId":"gmail"}',
  'McpToolCalled {"catalogId":"gmail","tool":"search_threads","callClass":"Read","status":"done"}',
  'McpToolCalled {"catalogId":"gmail","tool":"get_thread","callClass":"Read","status":"done"}',
  "ApprovalPending",
  'McpToolCalled {"catalogId":"gmail","tool":"send_message","callClass":"Lasting","status":"done"}',
  '"result":"executed"',
  "ApprovalPending",
  'McpToolCalled {"catalogId":"gmail","tool":"create_draft","callClass":"Lasting","status":"done"}',
  '"result":"executed"',
  'AutoReviewed {"toolName":"call_mcp_tool","job":"private_addition","answer":"allow"}',
  'McpToolCalled {"catalogId":"gmail","tool":"create_draft","callClass":"Lasting","status":"done"}',
  "ApprovalPending",
  'McpToolCalled {"catalogId":"gmail","tool":"create_draft","callClass":"Lasting","status":"done"}',
  '"result":"executed"',
  'McpConnectionRemoved {"catalogId":"gmail","revocation":"revoked"}',
];

export const gmailChangeJournalLines = [
  'McpToolCalled {"catalogId":"gmail","tool":"unlabel_thread","callClass":"Undoable","status":"done"}',
  'McpToolCalled {"catalogId":"gmail","tool":"label_message","callClass":"Undoable","status":"done"}',
  'McpToolCalled {"catalogId":"gmail","tool":"label_thread","callClass":"Undoable","status":"done"}',
  "ApprovalPending",
  '"answer":"approve"',
  'McpToolCalled {"catalogId":"gmail","tool":"trash_thread","callClass":"Lasting","status":"done"}',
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
  seenTexts: readonly string[],
  expected: readonly string[]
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
  const missing = firstMissingInOrder(lines, expected);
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
