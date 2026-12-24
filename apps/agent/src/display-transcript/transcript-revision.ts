import { TranscriptRevisionSchema } from "@repo/contracts/transcript";
import { eq } from "drizzle-orm";
import { DateTime, Effect, Option } from "effect";

import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { displayTranscriptRevision } from "./display-transcript-schema.ts";

type TranscriptDatabase = AgentStorage["Service"]["database"];

const revisionSlot = 0;

export const raiseTranscriptRevision = (
  database: TranscriptDatabase,
  revision: string
) =>
  Effect.flatMap(DateTime.now, (now) =>
    database
      .insert(displayTranscriptRevision)
      .values({
        slot: revisionSlot,
        revision,
        raisedAt: DateTime.formatIso(now),
      })
      .onConflictDoUpdate({
        target: displayTranscriptRevision.slot,
        set: { revision, raisedAt: DateTime.formatIso(now) },
      })
  );

export const transcriptRevisionIn = (database: TranscriptDatabase) =>
  database
    .select({ revision: displayTranscriptRevision.revision })
    .from(displayTranscriptRevision)
    .where(eq(displayTranscriptRevision.slot, revisionSlot))
    .pipe(
      Effect.map((rows) =>
        Option.map(Option.fromUndefinedOr(rows.at(0)), ({ revision }) =>
          TranscriptRevisionSchema.make(revision)
        )
      )
    );
