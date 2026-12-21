import { isDeepStrictEqual } from "node:util";

import { Console, Effect } from "effect";

import type { FlowObservation } from "../../mcp-flow/flow-contract.ts";
import { defaultBehaviorConfig } from "../../src/behavior/behavior-config.ts";
import { connectDataNoticeOf } from "../../src/mcp/mcp-connect-notice.ts";
import {
  savedDraftReplies,
  sentMailReplies,
} from "../../src/mcp/mcp-mail-words.ts";
import { fakeScheduledTaskPrefix } from "../fake-schedule.ts";
import {
  fakeGmailOwner,
  fakeGmailTripAnswer,
  fakeGmailTripMailId,
} from "./fake-gmail-inbox.ts";
import {
  fakeGmailConnectMessage,
  fakeGmailDisconnectMessage,
  fakeGmailDraftReply,
  fakeGmailDraftRequest,
  fakeGmailDraftText,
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

const draftForAna = {
  to: ["ana@example.com"],
  subject: "Re: Our trip to Porto",
  body: fakeGmailDraftText,
};

const draftWrites = ({ gmailWrites }: FlowObservation) =>
  gmailWrites.filter(({ tool }) => tool === "create_draft");

const expectNewDraft = Effect.fnUntraced(function* expectNewDraft(
  step: string,
  before: FlowObservation,
  after: FlowObservation
) {
  const added = draftWrites(after).slice(draftWrites(before).length);
  const [draft] = added;
  yield* flowCheck(
    step,
    added.length === 1 &&
      isDeepStrictEqual(draft?.arguments, {
        ...draftForAna,
        replyToMessageId: fakeGmailTripMailId,
      }) &&
      after.gmailSent.length === before.gmailSent.length,
    `the server got ${JSON.stringify(added)}`
  );
});

const saveTheAskedDraft = Effect.fnUntraced(function* saveTheAskedDraft({
  owner,
  observe,
}: FlowRun) {
  yield* Console.log("\n== 20b. Save a draft with no tap");
  const before = yield* observe;
  yield* owner.say(fakeGmailDraftRequest);
  const reply = yield* owner.nextMessage("answer after the draft");
  yield* flowCheck(
    "answer after the draft",
    reply.text ===
      `${fakeGmailDraftReply}\n\nSaved in Gmail: draft "${draftForAna.subject}" https://mail.google.com/mail/u/0/#drafts/draft-2` &&
      (reply.buttons ?? []).length === 0,
    `the answer is ${JSON.stringify(reply)}`
  );
  yield* expectNewDraft("the draft of the chat", before, yield* observe);
  yield* Console.log(
    "The draft is in Gmail with no tap, the Receipt has its link, and no mail left."
  );
});

const proposeTheScheduledDraft = Effect.fnUntraced(
  function* proposeTheScheduledDraft({ owner, observe }: FlowRun) {
    yield* Console.log("\n== 20c. The same call in a Scheduled Task waits");
    const before = yield* observe;
    yield* owner.say(`${fakeScheduledTaskPrefix}${fakeGmailDraftRequest}`);
    yield* owner.nextMessage("answer after the new Scheduled Task");
    yield* owner.nextMessageAtDueTime("message of the Scheduled Task");
    const proposal = yield* owner.nextMessage("Proposal of the draft");
    yield* expectText(
      "Proposal of the draft",
      proposal,
      `Gmail: save a draft to "ana@example.com", subject "${draftForAna.subject}"`
    );
    const waiting = yield* observe;
    yield* flowCheck(
      "Gmail writes before the tap on the Proposal",
      waiting.gmailWrites.length === before.gmailWrites.length,
      `the server got ${JSON.stringify(waiting.gmailWrites)}`
    );
    yield* owner.press(proposal, "Approve");
    yield* expectText(
      "Approve of the draft",
      yield* owner.nextEdit("Approve of the draft"),
      "Approved, done"
    );
    yield* owner.nextMessage("answer after the approved draft");
    yield* expectNewDraft("the approved draft", before, yield* observe);
    yield* Console.log(
      "The Scheduled Task saved nothing before the tap, and one draft after it."
    );
  }
);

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
    allowedWrites(after) ===
      "send_message, create_draft, create_draft, create_draft",
    `the server ran ${allowedWrites(after)}`
  );
  yield* Console.log(
    "The fake Gmail server got no call after the disconnect, and only the writes that the Owner tapped or asked for."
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
  yield* saveTheAskedDraft(run);
  yield* proposeTheScheduledDraft(run);
  yield* disconnectGmail(run);
  yield* checkFlowJournal(
    yield* run.observe,
    run.owner.seen,
    gmailJournalLines
  );
});
