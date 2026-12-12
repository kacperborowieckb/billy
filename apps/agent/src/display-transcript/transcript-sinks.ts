import type { ServerFrame } from "@repo/contracts/device-socket";
import { Effect, Option } from "effect";

import { DeviceSockets } from "./device-sockets.ts";
import { DisplayTranscript } from "./display-transcript.ts";

export interface TranscriptSinks {
  readonly transcript: DisplayTranscript["Service"];
  readonly sockets: DeviceSockets["Service"];
}

export const transcriptSinks = Effect.all({
  transcript: DisplayTranscript,
  sockets: DeviceSockets,
});

const transcriptChangedFrame = (transcript: DisplayTranscript["Service"]) =>
  Effect.map(
    transcript.revision,
    Option.match({
      onNone: (): ServerFrame => ({ _tag: "TranscriptChanged" }),
      onSome: (transcriptRevision): ServerFrame => ({
        _tag: "TranscriptChanged",
        transcriptRevision,
      }),
    })
  );

export const transcriptChanged = ({ transcript, sockets }: TranscriptSinks) =>
  transcriptChangedFrame(transcript).pipe(
    Effect.flatMap(sockets.notify),
    Effect.catchCause((cause) =>
      Effect.logWarning("The device sockets were not told to sync", cause)
    )
  );
