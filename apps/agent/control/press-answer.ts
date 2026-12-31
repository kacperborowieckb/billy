import { createHash } from "node:crypto";

import type {
  FakeTelegramDocument,
  FakeTelegramEdit,
} from "./fake-telegram-buttons.ts";

export interface PressAnswerSources {
  readonly edits: () => readonly FakeTelegramEdit[];
  readonly documents: () => readonly FakeTelegramDocument[];
}

export const pressAnswerReader = ({ edits, documents }: PressAnswerSources) => {
  const editsBefore = edits().length;
  const documentsBefore = documents().length;
  return () => {
    const answer = {
      edit: edits()[editsBefore],
      documents: documents().slice(documentsBefore),
    };
    return answer.edit === undefined && answer.documents.length === 0
      ? undefined
      : answer;
  };
};

export const documentBytesLine = ({ fileName, bytes }: FakeTelegramDocument) =>
  `Telegram sendDocument: ${fileName}, ${bytes.byteLength} bytes, SHA-256 ${createHash("sha256").update(bytes).digest("hex")}`;

export const documentText = ({ fileName, content }: FakeTelegramDocument) =>
  `${fileName} "${content}"`;
