import { Schema } from "effect";

export const journalFieldKinds = ["id", "code", "time", "content"] as const;

export type JournalFieldKind = (typeof journalFieldKinds)[number];

export const journalFieldAnnotation = "journalField";

const markedText = (kind: JournalFieldKind) =>
  Schema.String.annotate({ [journalFieldAnnotation]: kind });

export const IdText = markedText("id");

export const CodeText = markedText("code");

export const TimeText = markedText("time");

export const ContentText = markedText("content");
