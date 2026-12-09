import type { ReceivedFileKind } from "./file.ts";
import type { FileRefusal } from "./message-file.ts";

export interface ReceivedBytes {
  readonly _tag: "Bytes";
  readonly kind: ReceivedFileKind;
  readonly bytes: Uint8Array;
  readonly mediaType: string;
  readonly name: string;
  readonly durationSeconds: number | undefined;
  readonly ownerRecorded: boolean;
}

export interface RefusedFile {
  readonly _tag: "Refused";
  readonly reason: FileRefusal;
}

export type ReceivedFile = ReceivedBytes | RefusedFile;
