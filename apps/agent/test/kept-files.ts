import type { KeepFileRequest } from "../src/file/files.ts";

export const keptPhoto: KeepFileRequest = {
  kind: "photo",
  mediaType: "image/jpeg",
  name: "lease.jpg",
  bytes: new Uint8Array([1, 2, 3]),
  sourceEventId: "turn-file",
  channel: "telegram",
  origin: "owner_sent",
  trustLevel: "untrusted",
};
