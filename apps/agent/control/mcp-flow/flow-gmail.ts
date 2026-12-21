import { Console, Effect } from "effect";

import type { FlowObservation } from "../../mcp-flow/flow-contract.ts";
import { defaultBehaviorConfig } from "../../src/behavior/behavior-config.ts";
import { connectDataNoticeOf } from "../../src/mcp/mcp-connect-notice.ts";
import {
  savedDraftReplies,
  sentMailReplies,
} from "../../src/mcp/mcp-mail-words.ts";
import { fakeGmailOwner, fakeGmailTripAnswer } from "./fake-gmail-inbox.ts";
import {
  fakeGmailConnectMessage,
  fakeGmailDisconnectMessage,
  fakeGmailMailRequest,
  fakeGmailMailToBen,
  fakeGmailReplyRequest,
  fakeGmailReplyText,
  fakeGmailTripQuestion,
} from "./fake-gmail-model.ts";
import { expectText, flowCheck } from "./flow-checks.ts";
import { checkFlowJournal, gmailJournalLines } from "./flow-journal.ts";
import type { FlowRun } from "./flow-run.ts";
import { signInWithPreRegisteredClient } from "./flow-sign-in-methods.ts";
import type { SignInMethodRun } from "./flow-sign-in-methods.ts";
import { gmailCatalogEntry } from "./gmail-profile-entry.ts";

const { catalogId, displayName } = gmailCatalogEntry;

export const connectGmail = Effect.fnUntraced(function* connectGmail(
  { owner }: FlowRun,
  signIn: SignInMethodRun
) {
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

export const askAboutTheTrip = Effect.fnUntraced(function* askAboutTheTrip({
  owner,
}: FlowRun) {
  yield* owner.say(fakeGmailTripQuestion);
  const answer = yield* owner.nextMessage("answer from the mail");
  yield* expectText("answer from the mail", answer, fakeGmailTripAnswer);
  yield* flowCheck(
    "answer from the mail",
    (answer.buttons ?? []).length === 0,
    "a mail read asked for Approval"
  );
});

const replyCardText = [
  "Gmail: Send this reply?",
  "",
  "To: ana@example.com",
  "Subject: Re: Our trip to Porto",
  "",
  fakeGmailReplyText,
].join("\n");

const mailCardButtons = "Send, Save as draft, No";

const sendTheReply = Effect.fnUntraced(function* sendTheReply({
  owner,
  observe,
}: FlowRun) {
  yield* Console.log("\n== 19. Send a reply with one tap");
  yield* owner.say(fakeGmailReplyRequest);
  yield* owner.nextMessage("reply before the mail card");
  const card = yield* owner.nextMessage("mail card");
  yield* flowCheck(
    "mail card",
    card.text === replyCardText,
    `the card is "${card.text}"`
  );
  const labels = (card.buttons ?? []).map(({ text }) => text).join(", ");
  yield* flowCheck(
    "mail card buttons",
    labels === mailCardButtons,
    `the buttons are ${labels}`
  );
  const before = yield* observe;
  yield* flowCheck(
    "Gmail writes before the tap",
    before.gmailWrites.length === 0,
    `the server got ${JSON.stringify(before.gmailWrites)}`
  );
  yield* owner.press(card, "Send");
  yield* owner.nextEdit("Send of the reply");
  yield* expectText(
    "answer after the send",
    yield* owner.nextMessage("answer after the send"),
    sentMailReplies.executed
  );
  const { gmailSent } = yield* observe;
  yield* flowCheck(
    "sent mail",
    gmailSent.length === 1 &&
      gmailSent[0]?.["body"] === fakeGmailReplyText &&
      JSON.stringify(gmailSent[0]?.["to"]) === '["ana@example.com"]',
    `the server sent ${JSON.stringify(gmailSent)}`
  );
  yield* Console.log("One mail left after the tap, and it equals the card.");
});

const saveTheMailAsDraft = Effect.fnUntraced(function* saveTheMailAsDraft({
  owner,
  observe,
}: FlowRun) {
  yield* Console.log("\n== 20. Save a mail as a draft");
  yield* owner.say(fakeGmailMailRequest);
  yield* owner.nextMessage("reply before the second mail card");
  const card = yield* owner.nextMessage("second mail card");
  yield* expectText("second mail card", card, fakeGmailMailToBen.body);
  yield* owner.press(card, "Save as draft");
  yield* owner.nextEdit("Save as draft");
  yield* expectText(
    "answer after Save as draft",
    yield* owner.nextMessage("answer after Save as draft"),
    savedDraftReplies.executed
  );
  const { gmailSent } = yield* observe;
  yield* flowCheck(
    "sent mail after Save as draft",
    gmailSent.length === 1,
    `the server sent ${JSON.stringify(gmailSent)}`
  );
});

const allowedWrites = (observation: FlowObservation) =>
  observation.gmailWrites
    .filter(({ outcome }) => outcome === "Allowed")
    .map(({ tool }) => tool)
    .join(", ");

const disconnectGmail = Effect.fnUntraced(function* disconnectGmail(
  run: FlowRun
) {
  const { owner, observe } = run;
  yield* Console.log("\n== 21. Disconnect Gmail");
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
    allowedWrites(after) === "send_message, create_draft",
    `the server ran ${allowedWrites(after)}`
  );
  yield* Console.log(
    "The fake Gmail server got no call after the disconnect, and only the two writes that the Owner tapped."
  );
});

export const gmailFlow = Effect.fnUntraced(function* gmailFlow(
  run: FlowRun,
  signIn: SignInMethodRun
) {
  yield* Console.log("\n== 17. Connect Gmail");
  yield* connectGmail(run, signIn);
  yield* Console.log("\n== 18. Ask about a mail");
  yield* askAboutTheTrip(run);
  yield* sendTheReply(run);
  yield* saveTheMailAsDraft(run);
  yield* disconnectGmail(run);
  yield* checkFlowJournal(
    yield* run.observe,
    run.owner.seen,
    gmailJournalLines
  );
});
