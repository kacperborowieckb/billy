import { asc, eq, inArray, max } from "drizzle-orm";
import { Effect, Option } from "effect";

import type { Files, JobPicture, StoredFile } from "../file/files.ts";
import { markUntrustedContent } from "../notes/note.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import {
  backgroundJobPictures,
  backgroundJobs,
} from "./background-job-schema.ts";

type Database = AgentStorage["Service"]["database"];

export type TakenPicture = typeof backgroundJobPictures.$inferSelect;

export const shownCaptionOf = ({
  caption,
  holdsSiteText,
}: Pick<TakenPicture, "caption" | "holdsSiteText">) =>
  holdsSiteText ? markUntrustedContent(caption) : caption;

export interface NewPicture extends JobPicture {
  readonly takenInEventId: string;
  readonly url: string;
  readonly holdsSiteText: boolean;
}

export const deletePicturesOf = (
  database: Database,
  jobIds: readonly string[]
) =>
  database
    .delete(backgroundJobPictures)
    .where(inArray(backgroundJobPictures.jobId, [...jobIds]));

export const takenPicturesOf = (
  database: Database,
  files: Files["Service"]
) => {
  const isRunning = (jobId: string) =>
    database
      .select({ status: backgroundJobs.status })
      .from(backgroundJobs)
      .where(eq(backgroundJobs.jobId, jobId))
      .pipe(Effect.map(([job]) => job?.status === "running"));

  const keepFile = Effect.fnUntraced(function* keepFile(picture: JobPicture) {
    if (!(yield* isRunning(picture.jobId))) {
      return Option.none<StoredFile>();
    }
    const kept = yield* files.keepJobPicture(picture);
    if (Option.isNone(kept) || (yield* isRunning(picture.jobId))) {
      return kept;
    }
    yield* files.deleteJobPicture(kept.value.fileId);
    return Option.none<StoredFile>();
  });

  const ofJob = (jobId: string) =>
    database
      .select()
      .from(backgroundJobPictures)
      .where(eq(backgroundJobPictures.jobId, jobId))
      .orderBy(asc(backgroundJobPictures.pictureNumber));

  const insertNext = (
    picture: Omit<TakenPicture, "pictureNumber" | "isSent">
  ) =>
    database.transaction(() =>
      Effect.gen(function* insertNextEffect() {
        if (!(yield* isRunning(picture.jobId))) {
          return Option.none<TakenPicture>();
        }
        const [last] = yield* database
          .select({ number: max(backgroundJobPictures.pictureNumber) })
          .from(backgroundJobPictures)
          .where(eq(backgroundJobPictures.jobId, picture.jobId));
        const [row] = yield* database
          .insert(backgroundJobPictures)
          .values({ ...picture, pictureNumber: (last?.number ?? 0) + 1 })
          .returning();
        return Option.some(
          row ?? (yield* Effect.die("The picture row was not written"))
        );
      })
    );

  const keep = Effect.fnUntraced(function* keep({
    takenInEventId,
    url,
    holdsSiteText,
    ...picture
  }: NewPicture) {
    const kept = yield* keepFile(picture);
    if (Option.isNone(kept)) {
      return Option.none<TakenPicture>();
    }
    const { fileId } = kept.value;
    const taken = yield* insertNext({
      jobId: picture.jobId,
      takenInEventId,
      fileId,
      url,
      caption: picture.caption,
      holdsSiteText,
    });
    if (Option.isNone(taken)) {
      yield* files.deleteJobPicture(fileId);
    }
    return taken;
  });

  return { isRunning, keep, keepFile, ofJob };
};
