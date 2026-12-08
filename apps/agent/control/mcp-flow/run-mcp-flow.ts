import { isDeepStrictEqual } from "node:util";

import { Console, Effect } from "effect";

import {
  clientTestMcpCatalogEntry,
  clientTestMcpCatalogId,
} from "../../src/mcp/mcp-test-catalog.ts";
import { startLocalFakes } from "../local-fakes.ts";
import { startLocalWorker, temporarySecrets } from "../local-worker.ts";
import { addOwner, renderAddedOwner } from "../operator.ts";
import { calendarCatalogEntry } from "./calendar-profile-entry.ts";
import { fakeCalendarOrigin } from "./fake-calendar.ts";
import { fakeNotionFollowUpSeparator } from "./fake-notion-model.ts";
import { fakeNotionPageIds, fakeNotionWorkspaceName } from "./fake-notion.ts";
import {
  calendarAddIsUndone,
  calendarBatch,
  calendarLinesNameTheEvent,
} from "./flow-calendar.ts";
import { changedToolsRunNothing } from "./flow-changed-tools.ts";
import { expectText, flowCheck } from "./flow-checks.ts";
import { detailsShowTheCall } from "./flow-details.ts";
import { checkFlowJournal } from "./flow-journal.ts";
import { readFlowObservation } from "./flow-observation.ts";
import { flowOwner } from "./flow-owner.ts";
import { restoreShowsItsChanges } from "./flow-restore.ts";
import { callsOf } from "./flow-run.ts";
import type { FlowRun } from "./flow-run.ts";
import { serverQuestionAsksTheOwner } from "./flow-server-question.ts";
import {
  signInWithApiKey,
  signInWithPreRegisteredClient,
} from "./flow-sign-in-methods.ts";
import {
  flowOperatorClient,
  flowTestServerUrl,
} from "./flow-sign-in-secrets.ts";
import { signInThroughEdge } from "./flow-sign-in.ts";
import { changeFlowTool } from "./flow-tool-change.ts";

const flowWorkerMain = "mcp-flow/worker.ts";
const flowEdgePublicUrl = "https://edge.mcp-flow.invalid";
const flowTelegramUserId = 535_353;

const createdTitle = "Project Hail Mary";
const insertedText = "Piranesi";
const replacementText = "Dune";
const followUpText = "Emma";
const commentText = "Booked";

const followUpArguments = {
  page_id: fakeNotionPageIds.readingList,
  command: "insert_content",
  content: followUpText,
};

const approvedArguments = {
  page_id: fakeNotionPageIds.readingList,
  command: "replace_content",
  new_str: replacementText,
};

interface ReviewedWrite {
  readonly say: string;
  readonly tool: string;
  readonly done: string;
}

const connect = Effect.fnUntraced(function* connect(run: FlowRun) {
  const { owner, workerUrl, botToken } = run;
  yield* Console.log("\n== 1. Connect");
  yield* owner.say("notion connect");
  yield* owner.nextMessage("connect reply");
  const invitation = yield* owner.nextMessage("Connect button");
  const loginUrl = invitation.buttons?.[0]?.login_url?.url;
  yield* flowCheck(
    "Connect button",
    loginUrl?.startsWith(`${flowEdgePublicUrl}/mcp/connect?c=notion`) === true,
    `no login_url button: ${invitation.text}`
  );
  const buttonUrl = new URL(loginUrl ?? flowEdgePublicUrl);
  yield* signInThroughEdge({
    workerUrl,
    botToken,
    telegramUserId: flowTelegramUserId,
    buttonUrl,
  });
  const connected = yield* owner.nextMessage("connected message");
  yield* expectText(
    "connected message",
    connected,
    `Connected Notion (account ${fakeNotionWorkspaceName})`
  );
  return buttonUrl;
});

const signInRunOf = (
  { owner, workerUrl, botToken }: FlowRun,
  buttonUrl: URL
) => ({
  owner,
  workerUrl,
  botToken,
  telegramUserId: flowTelegramUserId,
  buttonUrl,
});

const signInWithTheOtherMethods = Effect.fnUntraced(
  function* signInWithTheOtherMethods(run: FlowRun, buttonUrl: URL) {
    const signInRun = signInRunOf(run, buttonUrl);
    yield* Console.log("\n== 13. Connect with a pre-registered client");
    yield* signInWithPreRegisteredClient(
      signInRun,
      clientTestMcpCatalogEntry(flowTestServerUrl)
    );
    yield* Console.log("\n== 14. Connect with an API key");
    yield* signInWithApiKey(signInRun);
  }
);

const calendarChangesNameTheEvent = Effect.fnUntraced(
  function* calendarChangesNameTheEvent(run: FlowRun, buttonUrl: URL) {
    yield* Console.log("\n== 15. A calendar change names the event");
    yield* signInWithPreRegisteredClient(
      signInRunOf(run, buttonUrl),
      calendarCatalogEntry
    );
    yield* calendarLinesNameTheEvent(run);
    yield* Console.log("\n== 15b. Five calendar calls wait as one Batch");
    yield* calendarBatch(run);
    yield* Console.log("\n== 15e. Undo of an added calendar event");
    yield* calendarAddIsUndone(run);
  }
);

const findAndRead = Effect.fnUntraced(function* findAndRead({
  owner,
}: FlowRun) {
  yield* Console.log("\n== 2. Find");
  yield* owner.say("notion find create pages");
  yield* expectText(
    "find",
    yield* owner.nextMessage("find"),
    "notion-create-pages"
  );
  yield* Console.log("\n== 3. Read");
  yield* owner.say("notion read reading list");
  const read = yield* owner.nextMessage("read");
  yield* expectText("read", read, "Project Hail Mary, Piranesi");
  yield* flowCheck(
    "read",
    (read.buttons ?? []).length === 0,
    "a read asked for Approval"
  );
});

const runWithNoApproval = Effect.fnUntraced(function* runWithNoApproval(
  run: FlowRun,
  { say, tool, done }: ReviewedWrite
) {
  const { owner } = run;
  yield* owner.say(say);
  const reply = yield* owner.nextMessage(done);
  yield* expectText(done, reply, done);
  yield* flowCheck(
    done,
    (reply.buttons ?? []).length === 0,
    "the call asked for Approval"
  );
  const calls = yield* callsOf(run, tool);
  yield* flowCheck(
    done,
    calls.length === 1,
    `the server got ${JSON.stringify(calls)}`
  );
  yield* Console.log(
    `The fake Notion server ran ${tool} after Auto-review, with no Approval.`
  );
});

const writeAfterReview = Effect.fnUntraced(function* writeAfterReview(
  run: FlowRun
) {
  yield* Console.log("\n== 4. Create a page");
  yield* runWithNoApproval(run, {
    say: `notion create ${createdTitle}`,
    tool: "notion-create-pages",
    done: `Created page ${createdTitle}.`,
  });
  yield* Console.log("\n== 5. Add text to a page");
  yield* runWithNoApproval(run, {
    say: `notion insert ${insertedText}`,
    tool: "notion-update-page",
    done: `Added ${insertedText}.`,
  });
});

const proposeAndApprove = Effect.fnUntraced(function* proposeAndApprove(
  run: FlowRun
) {
  const { owner } = run;
  yield* Console.log("\n== 6. Propose to replace the page");
  const before = yield* callsOf(run, "notion-update-page");
  const request = `notion replace ${replacementText}${fakeNotionFollowUpSeparator}${followUpText}`;
  yield* owner.say(request);
  yield* owner.nextMessage("replace reply");
  const approval = yield* owner.nextMessage("Approval request");
  yield* expectText(
    "Approval request",
    approval,
    `Notion: update page "Reading list": "replace_content", text "${replacementText}" (name from Notion)`
  );
  const waiting = yield* callsOf(run, "notion-update-page");
  yield* flowCheck(
    "Approval request",
    waiting.length === before.length,
    "the replace ran before Approve"
  );

  yield* Console.log("\n== 7. Details");
  yield* owner.press(approval, "Details");
  const details = yield* owner.nextDocument("Details");
  yield* flowCheck(
    "Details",
    detailsShowTheCall(details.content, {
      connection: "notion",
      tool: "notion-update-page",
      arguments: approvedArguments,
    }),
    "the file does not hold the full arguments"
  );

  yield* Console.log("\n== 8. Approve");
  yield* owner.press(approval, "Approve");
  yield* owner.nextEdit("Approve");
  yield* expectText(
    "answer after Approve",
    yield* owner.nextMessage("answer after Approve"),
    "Code ran the approved call once."
  );
  const calls = yield* callsOf(run, "notion-update-page");
  yield* flowCheck(
    "Approve",
    calls.length === before.length + 2 &&
      isDeepStrictEqual(calls.at(-2)?.arguments, approvedArguments) &&
      isDeepStrictEqual(calls.at(-1)?.arguments, followUpArguments),
    `the server got ${JSON.stringify(calls)}`
  );
  yield* Console.log(
    "The fake Notion server replaced the page one time with the approved arguments."
  );
  const review = run.reviews().at(-1);
  yield* flowCheck(
    "review in the reply Turn",
    review?.currentTexts.includes(request) === true,
    `the reviewer got ${JSON.stringify(review)}`
  );
  yield* Console.log(
    `The reply Turn added ${followUpText} after Auto-review, and the reviewer got "${request}" as a current Owner message.`
  );
});

const commentAsks = Effect.fnUntraced(function* commentAsks(run: FlowRun) {
  const { owner } = run;
  yield* Console.log("\n== 9. A comment to other people always asks");
  yield* owner.say(`notion comment ${commentText}`);
  yield* owner.nextMessage("comment reply");
  const approval = yield* owner.nextMessage("comment Approval request");
  yield* expectText(
    "comment Approval request",
    approval,
    `Notion: comment on page "${fakeNotionPageIds.tripPlan}": "${commentText}"`
  );
  yield* owner.reject(approval, "Reject of the comment");
  const calls = yield* callsOf(run, "notion-create-comment");
  yield* flowCheck(
    "comment",
    calls.length === 0,
    `the server got ${JSON.stringify(calls)}`
  );
  yield* Console.log("The fake Notion server got no comment.");
});

const trashWithOneApproval = Effect.fnUntraced(function* trashWithOneApproval({
  owner,
  observe,
}: FlowRun) {
  yield* Console.log("\n== 10. Move a page to Trash");
  yield* owner.say(`notion trash ${fakeNotionPageIds.tripPlan}`);
  yield* owner.nextMessage("trash reply");
  const approval = yield* owner.nextMessage("Trash Approval request");
  yield* expectText(
    "Trash Approval request",
    approval,
    'Notion: move to Trash the page "Trip plan" (title from Notion)'
  );
  yield* owner.press(approval, "Approve");
  yield* expectText(
    "Approve of the Trash call",
    yield* owner.nextEdit("Approve of the Trash call"),
    "Approved, done"
  );
  yield* owner.nextMessage("answer after the Trash call");
  const { serverCalls } = yield* observe;
  const calls = serverCalls.filter(
    ({ tool }) => tool === "notion-delete-pages"
  );
  yield* flowCheck(
    "Trash",
    calls.length === 1 &&
      isDeepStrictEqual(calls[0]?.arguments, {
        page_ids: [fakeNotionPageIds.tripPlan],
        user_confirmed: true,
      }),
    `the server got ${JSON.stringify(calls)}`
  );
  yield* Console.log(
    "The fake Notion server moved the page to Trash with user_confirmed, which the Approve press set."
  );
});

const disconnect = Effect.fnUntraced(function* disconnect({ owner }: FlowRun) {
  yield* Console.log("\n== 12. Disconnect");
  yield* owner.say("notion disconnect");
  yield* owner.nextMessage("disconnect reply");
  const approval = yield* owner.nextMessage("disconnect Approval request");
  yield* expectText(
    "disconnect Approval request",
    approval,
    "Disconnect Notion"
  );
  yield* owner.press(approval, "Approve");
  yield* expectText(
    "Approve of the disconnect",
    yield* owner.nextEdit("Approve of the disconnect"),
    "Approved, done"
  );
  yield* expectText(
    "answer after the disconnect",
    yield* owner.nextMessage("answer after the disconnect"),
    "Notion is disconnected"
  );
});

export const runMcpFlow = Effect.gen(function* runMcpFlowEffect() {
  const fakes = yield* startLocalFakes({
    reviewAnswers: [
      { answer: "allow" },
      { answer: "allow" },
      { answer: "allow" },
      { answer: "allow" },
    ],
  });
  const secrets = temporarySecrets();
  const workerUrl = yield* startLocalWorker({
    main: flowWorkerMain,
    vars: {
      TELEGRAM_API_URL: fakes.telegramApiUrl,
      AI_GATEWAY_URL: fakes.aiGatewayUrl,
      EDGE_PUBLIC_URL: flowEdgePublicUrl,
      MCP_TEST_SERVER_URL: flowTestServerUrl,
    },
    secrets: {
      ...secrets,
      MCP_OAUTH_CLIENTS: JSON.stringify(
        Object.fromEntries(
          [
            [clientTestMcpCatalogId, new URL(flowTestServerUrl).origin],
            [calendarCatalogEntry.catalogId, fakeCalendarOrigin],
          ].map(([catalogId, issuer]) => [
            catalogId,
            {
              issuer,
              client_id: flowOperatorClient.clientId,
              client_secret: flowOperatorClient.clientSecret,
            },
          ])
        )
      ),
    },
  });
  yield* Console.log(
    `Local Worker: ${workerUrl.origin} (temporary storage, fake Telegram, fake model, fake Notion, no network)`
  );
  const added = yield* addOwner({
    workerUrl: workerUrl.origin,
    token: secrets.OPERATOR_TOKEN,
    telegramUserId: flowTelegramUserId,
  });
  yield* Console.log(renderAddedOwner(added));
  const owner = yield* flowOwner({
    workerUrl,
    webhookSecret: secrets.TELEGRAM_WEBHOOK_SECRET,
    telegramUserId: flowTelegramUserId,
    fakes,
  });
  const operator = {
    workerUrl,
    token: secrets.OPERATOR_TOKEN,
    ownerId: added.ownerId,
  };
  const observe = readFlowObservation(operator);
  const run: FlowRun = {
    owner,
    workerUrl,
    botToken: secrets.TELEGRAM_BOT_TOKEN,
    device: { ...operator, workerUrl: workerUrl.origin },
    observe,
    reviews: fakes.reviews,
    changeTool: (tool) => changeFlowTool({ ...operator, tool }),
  };

  const buttonUrl = yield* connect(run);
  yield* findAndRead(run);
  yield* writeAfterReview(run);
  yield* proposeAndApprove(run);
  yield* commentAsks(run);
  yield* trashWithOneApproval(run);
  yield* restoreShowsItsChanges(run);
  yield* serverQuestionAsksTheOwner(run);
  yield* changedToolsRunNothing(run);
  yield* disconnect(run);
  yield* signInWithTheOtherMethods(run, buttonUrl);
  yield* calendarChangesNameTheEvent(run, buttonUrl);

  yield* Console.log("\n== 16. Journal");
  yield* checkFlowJournal(yield* observe, owner.seen);
  yield* Console.log("\nResult: the MCP flow passed.");
}).pipe(Effect.scoped);
