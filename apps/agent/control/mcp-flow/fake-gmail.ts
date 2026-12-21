import { textResult } from "../fake-mcp-options.ts";
import { createFakeMcpServer } from "../fake-mcp-server.ts";
import type { FakeMcpCallParams } from "../fake-mcp-server.ts";
import type { FakeMcpTool } from "../fake-mcp-tools.ts";
import type { FakeRegisteredClient } from "../fake-oauth-client.ts";
import { createFakeGmailConfirmations } from "./fake-gmail-confirmation.ts";
import type { FakeGmailConfirmation } from "./fake-gmail-confirmation.ts";
import { fakeGmailInbox, fakeGmailOwner } from "./fake-gmail-inbox.ts";
import type { FakeMail } from "./fake-gmail-inbox.ts";
import {
  createFakeGmailLabels,
  fakeGmailLabelList,
} from "./fake-gmail-labels.ts";
import { createFakeGmailOutbound } from "./fake-gmail-outbound.ts";
import type { FakeGmailDraft } from "./fake-gmail-outbound.ts";
import {
  FakeGmailQueryUnsupportedError,
  mailSearchOf,
} from "./fake-gmail-search.ts";
import gmailToolDefinitions from "./gmail-tool-definitions.json" with { type: "json" };

export const fakeGmailOrigin = "https://gmailmcp.googleapis.com";

export const fakeGmailTools: readonly FakeMcpTool[] = gmailToolDefinitions;

type ToolArguments = Readonly<Record<string, unknown>>;

export interface FakeGmailWrite {
  readonly tool: string;
  readonly arguments: ToolArguments;
  readonly outcome: FakeGmailConfirmation["_tag"];
}

type WriteAnswer = (tool: string, args: ToolArguments) => object | undefined;

interface FakeGmailMailboxOptions {
  readonly mails?: readonly FakeMail[];
  readonly drafts?: readonly FakeGmailDraft[];
  readonly answerWrite?: WriteAnswer;
}

const snippetCharacters = 120;
const threadPreviewMessages = 5;
const defaultPageSize = 20;

const structuredResult = (value: object) => ({
  ...textResult(JSON.stringify(value)),
  structuredContent: value,
});

const notFound = textResult("Requested entity was not found.", true);

const viewUrlOf = (threadId: string) =>
  `https://mail.google.com/mail/#all/${threadId}`;

const factsOf = (mail: FakeMail) => ({
  id: mail.id,
  threadId: mail.threadId,
  sender: mail.from.address,
  toRecipients: mail.to.map(({ address }) => address),
  ccRecipients: (mail.cc ?? []).map(({ address }) => address),
  addressDisplayNames: [mail.from, ...mail.to, ...(mail.cc ?? [])].map(
    ({ name, address }) => ({ displayName: name, emailAddress: address })
  ),
  date: mail.date,
  ...(mail.labelIds.length === 0 ? {} : { labelIds: mail.labelIds }),
  viewUrl: viewUrlOf(mail.threadId),
});

const previewOf = (mail: FakeMail) => ({
  ...factsOf(mail),
  subject: mail.subject,
  snippet: mail.body.slice(0, snippetCharacters),
});

const fullMessageOf = (mail: FakeMail) => ({
  ...previewOf(mail),
  plaintextBody: mail.body,
  attachmentIds: (mail.attachments ?? []).map(({ id }) => id),
  attachments: mail.attachments ?? [],
});

const messageIn = (mail: FakeMail, format: unknown) => {
  switch (format) {
    case "METADATA_ONLY": {
      return factsOf(mail);
    }
    case "MINIMAL": {
      return previewOf(mail);
    }
    default: {
      return fullMessageOf(mail);
    }
  }
};

const previewIn = (mail: FakeMail, view: unknown) => {
  switch (view) {
    case "THREAD_VIEW_IDS_ONLY": {
      return { id: mail.id, threadId: mail.threadId };
    }
    case "THREAD_VIEW_METADATA_ONLY": {
      return factsOf(mail);
    }
    default: {
      return previewOf(mail);
    }
  }
};

const chronological = (mails: readonly FakeMail[]) =>
  mails.toSorted((left, right) => left.date.localeCompare(right.date));

const threadOf = (mails: readonly FakeMail[], threadId: unknown) =>
  chronological(mails.filter((mail) => mail.threadId === threadId));

const searchThreads = (
  mails: readonly FakeMail[],
  { query, pageSize, view, includeTrash }: ToolArguments
) => {
  const text = typeof query === "string" ? query : "";
  const matches = mailSearchOf(
    includeTrash === true ? `${text} in:anywhere` : text
  );
  const newestFirst = chronological(mails).toReversed();
  const threadIds = [
    ...new Set(newestFirst.filter(matches).map(({ threadId }) => threadId)),
  ].slice(0, typeof pageSize === "number" ? pageSize : defaultPageSize);
  return threadIds.length === 0
    ? {}
    : {
        threads: threadIds.map((threadId) => {
          const messages = threadOf(mails, threadId);
          return {
            id: threadId,
            messageCount: messages.length,
            messages: messages
              .slice(-threadPreviewMessages)
              .map((mail) => previewIn(mail, view)),
            viewUrl: viewUrlOf(threadId),
          };
        }),
      };
};

const answerSearch = (mails: readonly FakeMail[], args: ToolArguments) => {
  try {
    return structuredResult(searchThreads(mails, args));
  } catch (error) {
    if (error instanceof FakeGmailQueryUnsupportedError) {
      return textResult(
        `The fake Gmail server does not know the search term ${error.message}`,
        true
      );
    }
    throw error;
  }
};

const answerRead = (
  mails: readonly FakeMail[],
  tool: string,
  args: ToolArguments
) => {
  switch (tool) {
    case "search_threads": {
      return answerSearch(mails, args);
    }
    case "get_thread": {
      const messages = threadOf(mails, args["threadId"]);
      return messages.length === 0
        ? notFound
        : structuredResult({
            id: args["threadId"],
            messageCount: messages.length,
            messages: messages.map((mail) =>
              messageIn(mail, args["messageFormat"])
            ),
            viewUrl: viewUrlOf(String(args["threadId"])),
          });
    }
    case "get_message": {
      const mail = mails.find(({ id }) => id === args["messageId"]);
      return mail === undefined
        ? notFound
        : structuredResult(messageIn(mail, args["messageFormat"]));
    }
    case "list_labels": {
      return structuredResult(fakeGmailLabelList);
    }
    default: {
      return structuredResult({});
    }
  }
};

const readTools = new Set(
  gmailToolDefinitions
    .filter(({ annotations }) => annotations.readOnlyHint)
    .map(({ name }) => name)
);

export const createFakeGmailMailbox = ({
  mails = fakeGmailInbox,
  drafts = [],
  answerWrite,
}: FakeGmailMailboxOptions = {}) => {
  const confirm = createFakeGmailConfirmations();
  const outbound = createFakeGmailOutbound(mails, drafts);
  const writes: FakeGmailWrite[] = [];
  const answerDraftRead = (args: ToolArguments) => {
    const answer = outbound.readDraft(args);
    if (answer === undefined) {
      return notFound;
    }
    return "content" in answer ? answer : structuredResult(answer);
  };
  const labels = createFakeGmailLabels(mails);
  const answerLabelWrite = (tool: string, args: ToolArguments) => {
    const answer = labels.write(tool, args);
    if (answer === undefined) {
      return;
    }
    return answer._tag === "Refused"
      ? textResult(answer.message, true)
      : structuredResult(answer.result);
  };
  const answerAllowedWrite = (tool: string, args: ToolArguments) =>
    answerWrite?.(tool, args) ??
    answerLabelWrite(tool, args) ??
    structuredResult(outbound.write(tool, args));
  return {
    writes,
    sent: outbound.sent,
    drafts: outbound.drafts,
    changeDraft: outbound.changeDraft,
    labels: labels.labels,
    answerTool: (
      tool: string,
      args: ToolArguments,
      params?: FakeMcpCallParams
    ): object => {
      if (readTools.has(tool)) {
        return tool === "get_draft"
          ? answerDraftRead(args)
          : answerRead(labels.mails(), tool, args);
      }
      const confirmation = confirm(tool, args, params);
      writes.push({ tool, arguments: args, outcome: confirmation._tag });
      return confirmation._tag === "Allowed"
        ? answerAllowedWrite(tool, args)
        : confirmation.answer;
    },
  };
};

export const createFakeGmail = (client: FakeRegisteredClient) => {
  const mailbox = createFakeGmailMailbox();
  const server = createFakeMcpServer({
    tools: fakeGmailTools,
    answerTool: mailbox.answerTool,
  });
  server.speakModernEra(true);
  server.oauth.requireToken(true);
  server.oauth.acceptOnlyClient(client);
  server.oauth.sendAccountName(false);
  server.oauth.sendIdTokenEmail(fakeGmailOwner.address);
  return {
    fetch: server.fetch,
    calls: server.calls,
    writes: mailbox.writes,
    sent: mailbox.sent,
    labels: mailbox.labels,
  };
};
