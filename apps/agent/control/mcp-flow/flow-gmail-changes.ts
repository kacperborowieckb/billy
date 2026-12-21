import { isDeepStrictEqual } from "node:util";

import { Console, Effect } from "effect";

import type { FlowObservation } from "../../mcp-flow/flow-contract.ts";
import { fakeGmailChanges, firstTripMailId } from "./fake-gmail-changes.ts";
import type { FakeGmailChange } from "./fake-gmail-changes.ts";
import { fakeGmailInbox } from "./fake-gmail-inbox.ts";
import { fakeGmailTravelLabel } from "./fake-gmail-labels.ts";
import { expectText, flowCheck } from "./flow-checks.ts";
import { askAboutTheTrip, connectGmail } from "./flow-gmail.ts";
import { checkFlowJournal, gmailChangeJournalLines } from "./flow-journal.ts";
import type { FlowRun } from "./flow-run.ts";
import type { SignInMethodRun } from "./flow-sign-in-methods.ts";
import { gmailCatalogEntry } from "./gmail-profile-entry.ts";

type MailLabels = FlowObservation["gmailLabels"];

const { displayName } = gmailCatalogEntry;

const mailIdsOf = (thread: unknown) =>
  fakeGmailInbox
    .filter(({ threadId }) => threadId === thread)
    .map(({ id }) => id);

const withChangedLabels = (
  labels: MailLabels,
  mailIds: readonly string[],
  change: (labelIds: readonly string[]) => readonly string[]
): MailLabels =>
  Object.fromEntries(
    Object.entries(labels).map(([id, labelIds]) => [
      id,
      mailIds.includes(id) ? change(labelIds).toSorted() : labelIds,
    ])
  );

const withTravel = (labelIds: readonly string[]) => [
  ...new Set([...labelIds, fakeGmailTravelLabel.id]),
];

const showLabels = (
  moment: string,
  labels: MailLabels,
  mailIds: readonly string[]
) =>
  Console.log(
    [
      `Labels ${moment}:`,
      ...mailIds.map((id) => `  ${id}: ${labels[id]?.join(", ")}`),
    ].join("\n")
  );

const expectLabels = Effect.fnUntraced(function* expectLabels(
  { observe }: FlowRun,
  expected: {
    readonly moment: string;
    readonly labels: MailLabels;
    readonly mailIds: readonly string[];
  }
) {
  const { gmailLabels } = yield* observe;
  yield* showLabels(expected.moment, gmailLabels, expected.mailIds);
  yield* flowCheck(
    `labels ${expected.moment}`,
    isDeepStrictEqual(gmailLabels, expected.labels),
    `the mailbox holds ${JSON.stringify(gmailLabels)}`
  );
});

const changeWithNoTap = Effect.fnUntraced(function* changeWithNoTap(
  { owner }: FlowRun,
  { request, tool, reply }: FakeGmailChange
) {
  yield* owner.say(request);
  const changed = yield* owner.nextMessage(tool);
  yield* expectText(tool, changed, reply);
  yield* expectText(tool, changed, `Done: change in ${displayName}`);
  return changed;
});

const changeAndUndo = Effect.fnUntraced(function* changeAndUndo(
  run: FlowRun,
  change: FakeGmailChange,
  changed: (labelIds: readonly string[]) => readonly string[]
) {
  const mailIds = mailIdsOf(change.arguments["threadId"]);
  const { gmailLabels: before } = yield* run.observe;
  yield* showLabels("before the change", before, mailIds);
  const reply = yield* changeWithNoTap(run, change);
  yield* expectLabels(run, {
    moment: "after the change",
    labels: withChangedLabels(before, mailIds, changed),
    mailIds,
  });
  yield* run.owner.press(reply, "Undo");
  yield* expectText(
    `Undo of ${change.tool}`,
    yield* run.owner.nextEdit(`Undo of ${change.tool}`),
    `Undone: change in ${displayName}`
  );
  yield* expectLabels(run, {
    moment: "after the Undo",
    labels: before,
    mailIds,
  });
});

const trashWithOneTap = Effect.fnUntraced(function* trashWithOneTap(
  run: FlowRun
) {
  const { owner, observe } = run;
  const {
    request,
    tool,
    arguments: args,
  } = fakeGmailChanges.trashShopNewsletter;
  const mailIds = mailIdsOf(args.threadId);
  const before = yield* observe;
  yield* owner.say(request);
  yield* owner.nextMessage("reply to the trash request");
  const approval = yield* owner.nextMessage("trash Approval request");
  yield* expectText(
    "trash Approval request",
    approval,
    `${displayName}: move to Trash the conversation`
  );
  yield* expectLabels(run, {
    moment: "before the tap",
    labels: before.gmailLabels,
    mailIds,
  });
  yield* owner.press(approval, "Approve");
  yield* expectText(
    "Approve of the trash",
    yield* owner.nextEdit("Approve of the trash"),
    "Approved, done"
  );
  yield* owner.nextMessage("answer after the trash");
  yield* expectLabels(run, {
    moment: "after the tap",
    labels: withChangedLabels(before.gmailLabels, mailIds, (labelIds) => [
      ...labelIds.filter((labelId) => labelId !== "INBOX"),
      "TRASH",
    ]),
    mailIds,
  });
  const { gmailWrites } = yield* observe;
  const outcomes = gmailWrites
    .filter((write) => write.tool === tool)
    .map(({ outcome }) => outcome);
  yield* flowCheck(
    "one tap for the trash",
    isDeepStrictEqual(outcomes, ["Asked", "Allowed"]),
    `the server answered ${JSON.stringify(outcomes)}`
  );
  yield* Console.log(
    "One tap on the card also answered the confirm question of the server."
  );
});

const blockedToolDoesNotRun = Effect.fnUntraced(
  function* blockedToolDoesNotRun({ owner, observe }: FlowRun) {
    const { request, tool, reply } = fakeGmailChanges.reportParcelMail;
    const before = yield* observe;
    yield* owner.say(request);
    const answer = yield* owner.nextMessage("answer about the blocked tool");
    yield* expectText("answer about the blocked tool", answer, reply);
    yield* flowCheck(
      "answer about the blocked tool",
      (answer.buttons ?? []).length === 0,
      "a blocked tool asked for Approval"
    );
    const after = yield* observe;
    yield* flowCheck(
      "blocked tool",
      after.serverCalls.length === before.serverCalls.length,
      `${tool} reached the server`
    );
    yield* Console.log(`The fake Gmail server got no ${tool} call.`);
  }
);

export const gmailChangesFlow = Effect.fnUntraced(function* gmailChangesFlow(
  run: FlowRun,
  signIn: SignInMethodRun
) {
  const { archiveTrip, labelFirstTripMail, labelTrip } = fakeGmailChanges;
  yield* Console.log("\n== 22. An Owner with only Gmail");
  yield* connectGmail(run, signIn);
  yield* askAboutTheTrip(run);

  yield* Console.log("\n== 23. Archive a conversation and undo it");
  yield* changeAndUndo(run, archiveTrip, (labelIds) =>
    labelIds.filter((labelId) => labelId !== "INBOX")
  );

  yield* Console.log(
    "\n== 24. Label a conversation with one mail that already has the label, and undo it"
  );
  const { gmailLabels } = yield* run.observe;
  yield* changeWithNoTap(run, labelFirstTripMail);
  yield* expectLabels(run, {
    moment: "with one labelled mail",
    labels: withChangedLabels(gmailLabels, [firstTripMailId], withTravel),
    mailIds: mailIdsOf(labelTrip.arguments.threadId),
  });
  yield* changeAndUndo(run, labelTrip, withTravel);

  yield* Console.log("\n== 25. Move a mail to Trash with one tap");
  yield* trashWithOneTap(run);

  yield* Console.log("\n== 26. A blocked Gmail tool");
  yield* blockedToolDoesNotRun(run);
  yield* checkFlowJournal(
    yield* run.observe,
    run.owner.seen,
    gmailChangeJournalLines
  );
});
