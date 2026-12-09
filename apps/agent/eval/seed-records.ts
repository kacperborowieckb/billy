import { eq } from "drizzle-orm";
import { DateTime, Effect } from "effect";

import { files as fileRows } from "../src/file/file-schema.ts";
import { Files } from "../src/file/files.ts";
import { AgentStorage } from "../src/personal-agent/agent-storage.ts";
import { dailyRhythm } from "../src/routine/check-in-rhythm.ts";
import { defaultCheckInConditions } from "../src/routine/routine-manifest.ts";
import { Routines } from "../src/routine/routines.ts";
import type { SeedFile, SeedTracker } from "./eval-contract.ts";
import { localClockTimeOf, ownerZone } from "./owner-clock.ts";

const seedRecordsEventId = "eval-seed-records";

const mediaTypes: Readonly<Record<SeedFile["kind"], string>> = {
  photo: "image/jpeg",
  pdf: "application/pdf",
};

const twoDigits = (value: number) => String(value).padStart(2, "0");

const localDayAgo = Effect.fnUntraced(function* localDayAgo(daysAgo: number) {
  const timeZone = yield* ownerZone;
  const { year, month, day } = DateTime.toParts(
    DateTime.subtract(DateTime.setZone(yield* DateTime.now, timeZone), {
      days: daysAgo,
    })
  );
  return `${year}-${twoDigits(month)}-${twoDigits(day)}`;
});

const instantDaysAgo = Effect.fnUntraced(function* instantDaysAgo(
  daysAgo: number
) {
  return DateTime.formatIso(
    DateTime.subtract(yield* DateTime.now, { days: daysAgo })
  );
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

const seedFile = Effect.fnUntraced(function* seedFile(
  file: SeedFile,
  position: number
) {
  const files = yield* Files;
  const { database } = yield* AgentStorage;
  const kept = yield* files.keep({
    kind: file.kind,
    mediaType: mediaTypes[file.kind],
    name: file.name,
    bytes: new TextEncoder().encode(file.extract),
    sourceEventId: `${seedRecordsEventId}-file-${position}`,
    channel: "telegram",
    origin: "owner_sent",
    trustLevel: "untrusted",
  });
  yield* files.recordExtract(kept.fileId, {
    state: "done",
    text: file.extract,
  });
  yield* database
    .update(fileRows)
    .set({ createdAt: yield* instantDaysAgo(file.daysAgo) })
    .where(eq(fileRows.fileId, kept.fileId));
});

export const seedTrackers = (trackers: readonly SeedTracker[]) =>
  Effect.forEach(trackers, seedTracker).pipe(
    Effect.map((counts) => counts.reduce((total, count) => total + count, 0))
  );

export const seedFiles = (seededFiles: readonly SeedFile[]) =>
  Effect.forEach(seededFiles, seedFile, { discard: true });
