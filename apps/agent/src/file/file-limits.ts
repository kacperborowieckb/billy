import { maxTakenFileBytes } from "@repo/contracts/upload";

import type { FileKind } from "./file.ts";

export const maxVoiceSeconds = 10 * 60;

export const maxPdfPages = 30;

export const isTooLargeToTake = (byteSize: number) =>
  byteSize > maxTakenFileBytes;

export interface FileLength {
  readonly durationSeconds: number | null;
  readonly pageCount: number | null;
}

export const isTooLongToRead = ({ durationSeconds, pageCount }: FileLength) =>
  (durationSeconds !== null && durationSeconds > maxVoiceSeconds) ||
  (pageCount !== null && pageCount > maxPdfPages);

export const lacksPageCount = ({
  kind,
  pageCount,
}: {
  readonly kind: FileKind;
  readonly pageCount: number | null;
}) => kind === "pdf" && pageCount === null;

export const lacksDuration = ({
  kind,
  durationSeconds,
}: {
  readonly kind: FileKind;
  readonly durationSeconds: number | null;
}) => kind === "voice" && durationSeconds === null;
