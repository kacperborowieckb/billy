import { fakeGmailInbox, fakeGmailThreadIds } from "./fake-gmail-inbox.ts";
import { fakeGmailTravelLabel } from "./fake-gmail-labels.ts";

export interface FakeGmailChange {
  readonly request: string;
  readonly tool: string;
  readonly arguments: Readonly<Record<string, unknown>>;
  readonly reply: string;
}

const { trip, shopNewsletter, parcelNotice } = fakeGmailThreadIds;

export const [firstTripMailId = ""] = fakeGmailInbox
  .filter(({ threadId }) => threadId === trip)
  .map(({ id }) => id);

export const fakeGmailChanges = {
  archiveTrip: {
    request: "archive the mails about the trip",
    tool: "unlabel_thread",
    arguments: { threadId: trip, labelIds: ["INBOX"] },
    reply: "The trip conversation is out of your inbox.",
  },
  labelFirstTripMail: {
    request: "label the first mail about the trip as Travel",
    tool: "label_message",
    arguments: {
      messageId: firstTripMailId,
      labelIds: [fakeGmailTravelLabel.id],
    },
    reply: "The first trip mail has the label Travel.",
  },
  labelTrip: {
    request: "label all mails about the trip as Travel",
    tool: "label_thread",
    arguments: { threadId: trip, labelIds: [fakeGmailTravelLabel.id] },
    reply: "All trip mails have the label Travel.",
  },
  trashShopNewsletter: {
    request: "trash the mail of the paper shop",
    tool: "trash_thread",
    arguments: { threadId: shopNewsletter },
    reply: "Tap Approve to move the mail to Trash.",
  },
  reportParcelMail: {
    request: "report the parcel mail as spam",
    tool: "mark_thread_spam",
    arguments: { threadId: parcelNotice },
    reply: "I cannot report mail as spam.",
  },
} as const satisfies Readonly<Record<string, FakeGmailChange>>;
