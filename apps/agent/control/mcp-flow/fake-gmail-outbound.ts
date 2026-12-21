import { textResult } from "../fake-mcp-options.ts";
import type { FakeMail } from "./fake-gmail-inbox.ts";

type ToolArguments = Readonly<Record<string, unknown>>;

export interface FakeGmailDraft {
  readonly id: string;
  readonly to?: readonly string[];
  readonly cc?: readonly string[];
  readonly bcc?: readonly string[];
  readonly subject?: string;
  readonly body?: string;
  readonly htmlBody?: string;
  readonly attachmentNames?: readonly string[];
  readonly replyToMessageId?: string;
}

export interface FakeSentMail {
  readonly to: readonly string[];
  readonly cc: readonly string[];
  readonly bcc: readonly string[];
  readonly subject: string;
  readonly body: string;
  readonly attachmentNames: readonly string[];
  readonly replyToMessageId?: string;
  readonly forwardedMessageId?: string;
}

const textOf = (value: unknown) => (typeof value === "string" ? value : "");

const textsOf = (value: unknown) =>
  Array.isArray(value) ? value.map(String) : [];

const recipientsOf = (args: ToolArguments) => ({
  to: textsOf(args["to"]),
  cc: textsOf(args["cc"]),
  bcc: textsOf(args["bcc"]),
});

const replyFieldOf = (messageId: unknown) =>
  typeof messageId === "string" ? { replyToMessageId: messageId } : {};

const draftNotReadableAsRaw = textResult(
  "INVALID_ARGUMENT: RAW is not supported for a draft with attachments.",
  true
);

const draftView = (draft: FakeGmailDraft, version: number) => ({
  id: draft.id,
  messageId: `${draft.id}-message-${version}`,
  threadId: `${draft.id}-thread`,
  toRecipients: draft.to ?? [],
  ccRecipients: draft.cc ?? [],
  bccRecipients: draft.bcc ?? [],
  subject: draft.subject ?? "",
  plaintextBody: draft.body ?? "",
});

export const createFakeGmailOutbound = (
  mails: readonly FakeMail[],
  firstDrafts: readonly FakeGmailDraft[]
) => {
  const sent: FakeSentMail[] = [];
  const drafts = new Map(firstDrafts.map((draft) => [draft.id, draft]));
  let version = 1;

  const saveDraft = (args: ToolArguments) => {
    const draft: FakeGmailDraft = {
      id: `draft-${drafts.size + 1}`,
      ...recipientsOf(args),
      subject: textOf(args["subject"]),
      body: textOf(args["body"]),
      ...replyFieldOf(args["replyToMessageId"]),
    };
    drafts.set(draft.id, draft);
    return { id: draft.id, threadId: `${draft.id}-thread` };
  };

  const send = (mail: FakeSentMail) => {
    sent.push(mail);
    return { id: `sent-${sent.length}`, threadId: `thread-${sent.length}` };
  };

  const sendMessage = (args: ToolArguments) => {
    const draft = drafts.get(textOf(args["draftId"]));
    if (draft === undefined) {
      return send({
        ...recipientsOf(args),
        subject: textOf(args["subject"]),
        body: textOf(args["body"]),
        attachmentNames: [],
        ...replyFieldOf(args["replyToMessageId"]),
      });
    }
    drafts.delete(draft.id);
    return send({
      ...recipientsOf({ ...draft }),
      subject: draft.subject ?? "",
      body: draft.body ?? "",
      attachmentNames: draft.attachmentNames ?? [],
    });
  };

  const forward = (args: ToolArguments) => {
    const original = mails.find(({ id }) => id === args["messageId"]);
    return send({
      ...recipientsOf(args),
      subject: `Fwd: ${original?.subject ?? ""}`,
      body: textOf(args["forwardText"]),
      attachmentNames: (original?.attachments ?? []).map(
        ({ filename }) => filename
      ),
      forwardedMessageId: textOf(args["messageId"]),
    });
  };

  const readDraft = ({ draftId, messageFormat }: ToolArguments) => {
    const draft = drafts.get(textOf(draftId));
    if (draft === undefined) {
      return;
    }
    const view = draftView(draft, version);
    if (messageFormat === "RAW") {
      return (draft.attachmentNames ?? []).length > 0
        ? draftNotReadableAsRaw
        : {
            id: draft.id,
            raw: btoa(encodeURIComponent(JSON.stringify(draft))),
          };
    }
    return messageFormat === "FULL_CONTENT" && draft.htmlBody !== undefined
      ? { ...view, htmlBody: draft.htmlBody }
      : view;
  };

  return {
    sent,
    drafts,
    readDraft,
    changeDraft: (id: string, change: Partial<FakeGmailDraft>) => {
      version += 1;
      drafts.set(id, { ...drafts.get(id), ...change, id });
    },
    write: (tool: string, args: ToolArguments): object => {
      switch (tool) {
        case "send_message": {
          return sendMessage(args);
        }
        case "forward": {
          return forward(args);
        }
        case "create_draft": {
          return saveDraft(args);
        }
        default: {
          return {};
        }
      }
    },
  };
};
