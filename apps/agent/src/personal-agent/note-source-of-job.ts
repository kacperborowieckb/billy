import { Effect, Option } from "effect";

import { Journal } from "../journal/journal.ts";
import { noteSourceOfEvent } from "../notes/note.ts";
import type { NoteSource } from "../notes/note.ts";
import { trustLevelOfBurst, turnEventOf } from "./burst.ts";
import type { Burst } from "./burst.ts";
import { Inbox } from "./inbox.ts";
import { burstOfTurn } from "./origin-burst.ts";
import type { OwnerMessageToolServices } from "./owner-message-tool-services.ts";

const startMessageOf = (burst: Burst): NoteSource => {
  const { eventId, channel, conversationId, channelMessageId } =
    noteSourceOfEvent(turnEventOf(burst));
  return {
    eventId,
    channel,
    conversationId,
    channelMessageId,
    trustLevel: trustLevelOfBurst(burst),
  };
};

export const noteSourceOfJob = Effect.fnUntraced(function* noteSourceOfJob(
  {
    backgroundJobs,
    inbox,
    journal,
  }: Pick<OwnerMessageToolServices, "backgroundJobs" | "inbox" | "journal">,
  jobId: string
) {
  const job = yield* backgroundJobs.byId(jobId);
  if (Option.isNone(job)) {
    return Option.none<NoteSource>();
  }
  return (yield* burstOfTurn(
    job.value.askedInEventId ?? job.value.startEventId
  ).pipe(
    Effect.provideService(Inbox, inbox),
    Effect.provideService(Journal, journal)
  )).pipe(Option.map(startMessageOf));
}, Effect.orDie);
