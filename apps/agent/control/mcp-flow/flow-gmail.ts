import { Console, Effect } from "effect";

import { defaultBehaviorConfig } from "../../src/behavior/behavior-config.ts";
import { connectDataNoticeOf } from "../../src/mcp/mcp-connect-notice.ts";
import { fakeGmailOwner, fakeGmailTripAnswer } from "./fake-gmail-inbox.ts";
import {
  fakeGmailConnectMessage,
  fakeGmailDisconnectMessage,
  fakeGmailTripQuestion,
} from "./fake-gmail-model.ts";
import { expectText, flowCheck } from "./flow-checks.ts";
import { checkFlowJournal, gmailJournalLines } from "./flow-journal.ts";
import type { FlowRun } from "./flow-run.ts";
import { signInWithPreRegisteredClient } from "./flow-sign-in-methods.ts";
import type { SignInMethodRun } from "./flow-sign-in-methods.ts";
import { gmailCatalogEntry } from "./gmail-profile-entry.ts";

const { catalogId, displayName } = gmailCatalogEntry;

const connectGmail = Effect.fnUntraced(function* connectGmail(
  { owner }: FlowRun,
  signIn: SignInMethodRun
) {
  yield* Console.log("\n== 17. Connect Gmail");
  yield* owner.say(fakeGmailConnectMessage);
  yield* owner.nextMessage("Gmail connect reply");
  const notice = yield* owner.nextMessage("Gmail data notice");
  yield* flowCheck(
    "Gmail data notice",
    notice.text ===
      connectDataNoticeOf(
        gmailCatalogEntry,
        defaultBehaviorConfig.traceRetentionDays
      ),
    `the message before the button is "${notice.text}"`
  );
  const invitation = yield* owner.nextMessage("Connect Gmail button");
  const loginUrl = invitation.buttons?.[0]?.login_url?.url;
  yield* flowCheck(
    "Connect Gmail button",
    loginUrl?.includes(`/mcp/connect?c=${catalogId}`) === true,
    `no login_url button: ${invitation.text}`
  );
  const connected = yield* signInWithPreRegisteredClient(
    { ...signIn, buttonUrl: new URL(loginUrl ?? signIn.buttonUrl) },
    gmailCatalogEntry
  );
  yield* expectText(
    "connected Gmail message",
    connected,
    `Connected ${displayName} (account ${fakeGmailOwner.address})`
  );
});

const askAboutTheTrip = Effect.fnUntraced(function* askAboutTheTrip({
  owner,
}: FlowRun) {
  yield* Console.log("\n== 18. Ask about a mail");
  yield* owner.say(fakeGmailTripQuestion);
  const answer = yield* owner.nextMessage("answer from the mail");
  yield* expectText("answer from the mail", answer, fakeGmailTripAnswer);
  yield* flowCheck(
    "answer from the mail",
    (answer.buttons ?? []).length === 0,
    "a mail read asked for Approval"
  );
});

const disconnectGmail = Effect.fnUntraced(function* disconnectGmail(
  run: FlowRun
) {
  const { owner, observe } = run;
  yield* Console.log("\n== 19. Disconnect Gmail");
  yield* owner.say(fakeGmailDisconnectMessage);
  yield* owner.nextMessage("Gmail disconnect reply");
  const approval = yield* owner.nextMessage("Gmail disconnect request");
  yield* expectText(
    "Gmail disconnect request",
    approval,
    `Disconnect ${displayName}`
  );
  yield* owner.press(approval, "Approve");
  yield* expectText(
    "Approve of the Gmail disconnect",
    yield* owner.nextEdit("Approve of the Gmail disconnect"),
    "Approved, done"
  );
  yield* owner.nextMessage("answer after the Gmail disconnect");
  const before = yield* observe;
  yield* owner.say(fakeGmailTripQuestion);
  yield* expectText(
    "question after the disconnect",
    yield* owner.nextMessage("question after the disconnect"),
    "I could not read your mail"
  );
  const after = yield* observe;
  yield* flowCheck(
    "calls after the disconnect",
    after.serverCalls.length === before.serverCalls.length,
    "a call reached the server after the disconnect"
  );
  yield* flowCheck(
    "Gmail writes",
    after.gmailWrites.length === 0,
    `the server got ${JSON.stringify(after.gmailWrites)}`
  );
  yield* Console.log(
    "The fake Gmail server got no call after the disconnect, and no write at all."
  );
});

export const gmailFlow = Effect.fnUntraced(function* gmailFlow(
  run: FlowRun,
  signIn: SignInMethodRun
) {
  yield* connectGmail(run, signIn);
  yield* askAboutTheTrip(run);
  yield* disconnectGmail(run);
  yield* checkFlowJournal(
    yield* run.observe,
    run.owner.seen,
    gmailJournalLines
  );
});
