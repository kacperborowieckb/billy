import { DateTime, Option } from "effect";

import { localTimeOf } from "../time/local-time.ts";
import { filePartsOf } from "./file-parts.ts";
import type { StoredFile } from "./files.ts";

const sentAtOf = (
  createdAt: string,
  timeZone: Option.Option<DateTime.TimeZone.Named>
) =>
  Option.match(timeZone, {
    onNone: () => createdAt,
    onSome: (zone) => localTimeOf(DateTime.makeUnsafe(createdAt), zone),
  });

export const foundFile = (
  file: StoredFile,
  timeZone: Option.Option<DateTime.TimeZone.Named>
) => ({
  fileId: file.fileId,
  name: file.name,
  ...(file.caption === null ? {} : { ownerCaption: file.caption }),
  kind: file.kind,
  forwarded: file.origin === "forwarded",
  ...(file.origin === "background_job" ? { madeByJob: true } : {}),
  sentAt: sentAtOf(file.createdAt, timeZone),
  extractState: file.extractState,
  partCount: filePartsOf(file.extract ?? "").length,
  ...(file.pageCount === null ? {} : { pageCount: file.pageCount }),
});
