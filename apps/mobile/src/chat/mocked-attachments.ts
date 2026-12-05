import { useState } from "react";

import type { Attachment, ChatEntry, ChatMessage } from "./messages";

export const attachmentsNotSupportedText =
  "I can't open photos, files, or voice memos yet. This one stays on your phone.";

export interface MockedAttachment {
  attachment: Attachment;
  afterEntryId: string | undefined;
}

const messagesOf = (
  { attachment }: MockedAttachment,
  index: number
): ChatMessage[] => [
  {
    kind: "message",
    id: `mocked-attachment-${index}`,
    sender: "you",
    text: "",
    attachment,
  },
  {
    kind: "message",
    id: `mocked-attachment-answer-${index}`,
    sender: "billy",
    text: attachmentsNotSupportedText,
  },
];

export const withMockedAttachments = (
  entries: readonly ChatEntry[],
  attachments: readonly MockedAttachment[]
): ChatEntry[] => {
  const shownIds = new Set(entries.map((entry) => entry.id));
  const after = (entryId: string | undefined) =>
    attachments.flatMap((mocked, index) =>
      mocked.afterEntryId === entryId ? messagesOf(mocked, index) : []
    );
  const unanchored = attachments.flatMap((mocked, index) =>
    mocked.afterEntryId === undefined || !shownIds.has(mocked.afterEntryId)
      ? messagesOf(mocked, index)
      : []
  );
  return [
    ...entries.flatMap((entry) => [entry, ...after(entry.id)]),
    ...unanchored,
  ];
};

export const useMockedAttachments = () => {
  const [attachments, setAttachments] = useState<readonly MockedAttachment[]>(
    []
  );
  const attach = (attachment: Attachment, shown: readonly ChatEntry[]) => {
    const afterEntryId = shown.findLast(
      (entry) =>
        (entry.kind === "message" || entry.kind === "approvals") &&
        !entry.id.startsWith("mocked-attachment")
    )?.id;
    setAttachments((current) => [...current, { attachment, afterEntryId }]);
  };
  return { attachments, attach };
};
