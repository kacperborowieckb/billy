export const receivedFileKinds = ["photo", "pdf", "voice"] as const;

export type ReceivedFileKind = (typeof receivedFileKinds)[number];

export const isReceivedFileKind = (kind: string): kind is ReceivedFileKind =>
  receivedFileKinds.some((received) => received === kind);

export const fileKinds = [...receivedFileKinds, "text"] as const;

export type FileKind = (typeof fileKinds)[number];

export const fileKindNames: Readonly<Record<FileKind, string>> = {
  photo: "photo",
  pdf: "PDF",
  voice: "recording",
  text: "text",
};

const madeFileOrigins = ["background_job", "billy_page", "first_look"] as const;

export type MadeFileOrigin = (typeof madeFileOrigins)[number];

export const fileOrigins = [
  "owner_sent",
  "forwarded",
  ...madeFileOrigins,
] as const;

export type FileOrigin = (typeof fileOrigins)[number];

export const extractStates = [
  "pending",
  "done",
  "too_large",
  "failed",
] as const;

export type ExtractState = (typeof extractStates)[number];

export const firstFileVersion = 1;
