import { Console, Effect } from "effect";

import {
  clientTestMcpCatalogEntry,
  clientTestMcpCatalogId,
} from "../../src/mcp/mcp-test-catalog.ts";
import { startLocalFakes } from "../local-fakes.ts";
import { startLocalWorker, temporarySecrets } from "../local-worker.ts";
import { calendarCatalogEntry } from "./calendar-profile-entry.ts";
import { fakeCalendarOrigin } from "./fake-calendar.ts";
import { fakeGmailDraftRequest } from "./fake-gmail-model.ts";
import { fakeGmailOrigin } from "./fake-gmail.ts";
import { calendarGrants } from "./flow-calendar-grant.ts";
import {
  calendarAddIsUndone,
  calendarBatch,
  calendarLinesNameTheEvent,
} from "./flow-calendar.ts";
import { gmailChangesFlow } from "./flow-gmail-changes.ts";
import { gmailWatchFlow } from "./flow-gmail-watch.ts";
import { gmailFlow } from "./flow-gmail.ts";
import {
  calendarJournalLines,
  checkFlowJournal,
  notionJournalLines,
  signInJournalLines,
} from "./flow-journal.ts";
import {
  askForConnectButton,
  connectAndReadNotion,
  notionSteps,
} from "./flow-notion.ts";
import { expectReviews } from "./flow-reviews.ts";
import { flowRunFor } from "./flow-run-for.ts";
import type { FlowRun } from "./flow-run.ts";
import {
  signInWithApiKey,
  signInWithPreRegisteredClient,
} from "./flow-sign-in-methods.ts";
import {
  flowOperatorClient,
  flowTestServerUrl,
} from "./flow-sign-in-secrets.ts";
import { flowEdgePublicUrl } from "./flow-sign-in.ts";
import { setTimeZone } from "./flow-time-zone.ts";
import { weekPageFlow } from "./flow-week-page.ts";
import { gmailCatalogEntry } from "./gmail-profile-entry.ts";

const flowWorkerMain = "mcp-flow/worker.ts";
const flowTelegramUserId = 535_353;
const gmailOnlyTelegramUserId = 535_354;

type AddFlowOwner = ReturnType<typeof flowRunFor>;

const signInWithTheOtherMethods = Effect.fnUntraced(
  function* signInWithTheOtherMethods(run: FlowRun, buttonUrl: URL) {
    const signInRun = { ...run, buttonUrl };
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
      { ...run, buttonUrl },
      calendarCatalogEntry
    );
    yield* calendarLinesNameTheEvent(run).pipe(
      expectReviews(run, "the calendar lines", [])
    );
    yield* Console.log("\n== 15b. Five calendar calls wait as one Batch");
    yield* calendarBatch(run).pipe(
      expectReviews(run, "the calendar Batches", [])
    );
    yield* Console.log("\n== 15e. Undo of an added calendar event");
    yield* calendarAddIsUndone(run).pipe(
      expectReviews(run, "the calendar undo", [])
    );
    yield* calendarGrants(run);
  }
);

const weekPageSteps = Effect.fnUntraced(function* weekPageSteps(run: FlowRun) {
  yield* Console.log("\n== 15j. A page of the week with the calendar");
  yield* weekPageFlow(run).pipe(expectReviews(run, "the week page", []));
});

const signInSteps = (run: FlowRun, buttonUrl: URL) =>
  signInWithTheOtherMethods(run, buttonUrl).pipe(
    expectReviews(run, "the other sign-in methods", [])
  );

const gmailSteps = (run: FlowRun) =>
  gmailFlow(run).pipe(
    expectReviews(run, "the Gmail flow", {
      privateAdditions: [fakeGmailDraftRequest],
    })
  );

const gmailOnlySteps = Effect.fnUntraced(function* gmailOnlySteps(
  addFlowOwner: AddFlowOwner
) {
  const run = yield* addFlowOwner(gmailOnlyTelegramUserId);
  yield* gmailChangesFlow(run).pipe(
    expectReviews(run, "the Gmail changes", [])
  );
  yield* gmailWatchFlow(run).pipe(expectReviews(run, "the Gmail watch", []));
});

const journalStep = Effect.fnUntraced(function* journalStep(
  run: FlowRun,
  expected: readonly string[]
) {
  yield* Console.log("\n== 16. Journal");
  yield* checkFlowJournal(yield* run.observe, run.owner.seen, expected);
});

const runAllParts = Effect.fnUntraced(function* runAllParts(
  addFlowOwner: AddFlowOwner
) {
  const run = yield* addFlowOwner(flowTelegramUserId);
  const buttonUrl = yield* notionSteps(run);
  yield* signInSteps(run, buttonUrl);
  yield* calendarChangesNameTheEvent(run, buttonUrl);
  yield* weekPageSteps(run);
  yield* journalStep(run, [
    ...notionJournalLines,
    ...signInJournalLines,
    ...calendarJournalLines,
  ]);
  yield* gmailSteps(run);
  yield* gmailOnlySteps(addFlowOwner);
});

const runPartAlone = {
  notion: Effect.fnUntraced(function* notionAlone(addFlowOwner: AddFlowOwner) {
    const run = yield* addFlowOwner(flowTelegramUserId);
    yield* notionSteps(run);
    yield* journalStep(run, notionJournalLines);
  }),
  "sign-in": Effect.fnUntraced(function* signInAlone(
    addFlowOwner: AddFlowOwner
  ) {
    const run = yield* addFlowOwner(flowTelegramUserId);
    yield* signInSteps(run, yield* askForConnectButton(run));
    yield* journalStep(run, signInJournalLines);
  }),
  calendar: Effect.fnUntraced(function* calendarAlone(
    addFlowOwner: AddFlowOwner
  ) {
    const run = yield* addFlowOwner(flowTelegramUserId);
    yield* calendarChangesNameTheEvent(run, yield* connectAndReadNotion(run));
    yield* journalStep(run, calendarJournalLines);
  }),
  "week-page": Effect.fnUntraced(function* weekPageAlone(
    addFlowOwner: AddFlowOwner
  ) {
    const run = yield* addFlowOwner(flowTelegramUserId);
    yield* signInWithPreRegisteredClient(
      { ...run, buttonUrl: yield* askForConnectButton(run) },
      calendarCatalogEntry
    );
    yield* weekPageSteps(run);
  }),
  gmail: Effect.fnUntraced(function* gmailAlone(addFlowOwner: AddFlowOwner) {
    const run = yield* addFlowOwner(flowTelegramUserId);
    yield* setTimeZone(run);
    yield* gmailSteps(run);
  }),
  "gmail-only": gmailOnlySteps,
};

export type McpFlowPart = keyof typeof runPartAlone;

export const mcpFlowParts = Object.keys(runPartAlone) as McpFlowPart[];

export const runMcpFlow = Effect.fnUntraced(function* runMcpFlow(
  part: McpFlowPart | undefined
) {
  const fakes = yield* startLocalFakes();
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
            [gmailCatalogEntry.catalogId, fakeGmailOrigin],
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
  const addFlowOwner = flowRunFor({ workerUrl, secrets, fakes });
  if (part === undefined) {
    yield* runAllParts(addFlowOwner);
    yield* Console.log("\nResult: the MCP flow passed.");
    return;
  }
  yield* runPartAlone[part](addFlowOwner);
  yield* Console.log(`\nResult: the ${part} part of the MCP flow passed.`);
}, Effect.scoped);
