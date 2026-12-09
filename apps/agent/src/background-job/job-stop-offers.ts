import { Effect } from "effect";

import { jobStopOfferOf } from "../channels/undo-offer.ts";
import { BackgroundJobs } from "./background-jobs.ts";

export const jobStopOffersOf = (startEventId: string) =>
  BackgroundJobs.pipe(
    Effect.flatMap((jobs) => jobs.startedBy(startEventId)),
    Effect.map((jobIds) => jobIds.map(jobStopOfferOf))
  );
