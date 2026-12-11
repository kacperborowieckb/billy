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

export const documentText = ({ fileName, content }: FakeTelegramDocument) =>
  `${fileName} "${content}"`;
