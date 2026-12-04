import { Effect } from "effect";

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

export const transcriptChanged = (sockets: DeviceSockets["Service"]) =>
  sockets
    .notify({ _tag: "TranscriptChanged" })
    .pipe(
      Effect.catchCause((cause) =>
        Effect.logWarning("The device sockets were not told to sync", cause)
      )
    );
