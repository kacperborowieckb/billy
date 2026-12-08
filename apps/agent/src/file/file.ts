export const fileKinds = ["photo", "pdf", "voice"] as const;

export type FileKind = (typeof fileKinds)[number];

export const fileKindNames: Readonly<Record<FileKind, string>> = {
  photo: "photo",
  pdf: "PDF",
  voice: "recording",
};

export const fileOrigins = ["owner_sent", "forwarded"] as const;

export type FileOrigin = (typeof fileOrigins)[number];

export const extractStates = [
  "pending",
  "done",
  "too_large",
  "failed",
] as const;

export type ExtractState = (typeof extractStates)[number];

export const firstFileVersion = 1;
