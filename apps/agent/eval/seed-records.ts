import { DateTime, Effect } from "effect";

import { maxPdfPages } from "../src/file/file-limits.ts";
import { Files } from "../src/file/files.ts";
import { dailyRhythm } from "../src/routine/check-in-rhythm.ts";
import { defaultCheckInConditions } from "../src/routine/routine-manifest.ts";
import { addDays, localPeriodOf } from "../src/routine/routine-period.ts";
import { Routines } from "../src/routine/routines.ts";
import type {
  SeedExtractFile,
  SeedFile,
  SeedPdfPagesFile,
  SeedTracker,
} from "./eval-contract.ts";
import { localClockTimeOf, ownerZone } from "./owner-clock.ts";
import { textPdf } from "./text-pdf.ts";

const seedRecordsEventId = "eval-seed-records";

const mediaTypes: Readonly<Record<SeedFile["kind"], string>> = {
  photo: "image/jpeg",
  pdf: "application/pdf",
};

const localDayAgo = Effect.fnUntraced(function* localDayAgo(daysAgo: number) {
  return addDays(
    localPeriodOf(yield* DateTime.now, yield* ownerZone),
    -daysAgo
  );
});

const instantDaysAgo = Effect.fnUntraced(function* instantDaysAgo(
  daysAgo: number
) {
  return DateTime.subtract(yield* DateTime.now, { days: daysAgo });
});

const checkInAnHourAgo = Effect.gen(function* checkInAnHourAgoEffect() {
  const timeZone = yield* ownerZone;
  return localClockTimeOf(
    DateTime.subtract(yield* DateTime.now, { hours: 1 }),
    timeZone
  );
});

const seedTracker = Effect.fnUntraced(function* seedTracker(
  tracker: SeedTracker,
  position: number
) {
  const routines = yield* Routines;
  const sourceEventId = `${seedRecordsEventId}-tracker-${position}`;
  const { routine } = yield* routines.setUp({
    name: tracker.name,
    checkIn: {
      time: yield* checkInAnHourAgo,
      rhythm: dailyRhythm,
      ...defaultCheckInConditions,
    },
    fields: tracker.fields,
    dayMeaning: tracker.dayMeaning,
    timeZone: yield* ownerZone,
    trustLevel: "owner",
    sourceEventId,
  });
  const entries = yield* Effect.forEach(
    tracker.entries,
    Effect.fnUntraced(function* entryToLog({ daysAgo, values }) {
      return {
        routineId: routine.routineId,
        period: yield* localDayAgo(daysAgo),
        values,
      };
    })
  );
  const logged = yield* routines.log({
    entries,
    sourceOf: () => ({ recordState: "confirmed", trustLevel: "owner" }),
    origin: "words",
    sourceEventId,
  });
  return logged._tag === "Logged"
    ? logged.entries.length
    : yield* Effect.die(
        `The seed Tracker ${tracker.name} is invalid: ${logged.problems.join("; ")}`
      );
});

const seedExtractFile = Effect.fnUntraced(function* seedExtractFile(
  file: SeedExtractFile,
  position: number
) {
  const files = yield* Files;
  const kept = yield* files.keep({
    kind: file.kind,
    mediaType: mediaTypes[file.kind],
    name: file.name,
    ownerCaption: file.ownerCaption,
    bytes: new TextEncoder().encode(file.extract),
    sourceEventId: `${seedRecordsEventId}-file-${position}`,
    channel: "telegram",
    origin: "owner_sent",
    trustLevel: "untrusted",
    receivedAt: yield* instantDaysAgo(file.daysAgo),
  });
  yield* files.recordExtract(kept.fileId, {
    state: "done",
    text: file.extract,
  });
});

const pdfPagesExtractOf = ({ pages }: SeedPdfPagesFile) =>
  pages.length > maxPdfPages
    ? ({ state: "too_large" } as const)
    : ({ state: "done", text: pages.join("\n\n") } as const);

const seedPdfPagesFile = Effect.fnUntraced(function* seedPdfPagesFile(
  file: SeedPdfPagesFile,
  position: number
) {
  const files = yield* Files;
  const kept = yield* files.keep({
    kind: "pdf",
    mediaType: mediaTypes.pdf,
    name: file.name,
    bytes: textPdf(file.pages),
    pageCount: file.pages.length,
    sourceEventId: `${seedRecordsEventId}-file-${position}`,
    channel: "telegram",
    origin: file.forwarded === true ? "forwarded" : "owner_sent",
    trustLevel: "untrusted",
    receivedAt: yield* instantDaysAgo(file.daysAgo),
  });
  yield* files.recordExtract(kept.fileId, pdfPagesExtractOf(file));
});

const seedFile = (file: SeedFile, position: number) =>
  "pages" in file
    ? seedPdfPagesFile(file, position)
    : seedExtractFile(file, position);

export const seedTrackers = (trackers: readonly SeedTracker[]) =>
  Effect.forEach(trackers, seedTracker).pipe(
    Effect.map((counts) => counts.reduce((total, count) => total + count, 0))
  );

export const seedFiles = (seededFiles: readonly SeedFile[]) =>
  Effect.forEach(seededFiles, seedFile, { discard: true });
