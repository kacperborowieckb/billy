import { and, eq, inArray } from "drizzle-orm";
import { Effect } from "effect";

import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { backgroundJobPictures } from "./background-job-schema.ts";
import { placedItemsOf } from "./job-message-items.ts";
import type { InsertJobMessage } from "./job-message-queue.ts";
import type { PlacedPicture } from "./job-turn-tools.ts";
import type { takenPicturesOf } from "./taken-pictures.ts";

const sentPicturesText = (count: number) =>
  `Code sent ${count === 1 ? "1 picture" : `${count} pictures`} of the work that still ran.`;

export const pictureQueueOf =
  (
    database: AgentStorage["Service"]["database"],
    pictures: ReturnType<typeof takenPicturesOf>,
    insertMessage: InsertJobMessage
  ) =>
  (jobId: string, placed: readonly PlacedPicture[]) =>
    database.transaction(() =>
      Effect.gen(function* queuePicturesEffect() {
        const items = placedItemsOf(placed, yield* pictures.ofJob(jobId));
        if (items.length === 0 || !(yield* pictures.isRunning(jobId))) {
          return false;
        }
        yield* insertMessage(jobId, {
          kind: "pictures",
          text: sentPicturesText(placed.length),
          items,
          trustLevel: "owner",
        });
        yield* database
          .update(backgroundJobPictures)
          .set({ isSent: true })
          .where(
            and(
              eq(backgroundJobPictures.jobId, jobId),
              inArray(
                backgroundJobPictures.pictureNumber,
                placed.map(({ picture }) => picture)
              )
            )
          );
        return true;
      })
    );
