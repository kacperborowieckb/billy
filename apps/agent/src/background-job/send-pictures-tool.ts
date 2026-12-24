import { Effect, Schema } from "effect";

import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { RecordedToolServices } from "../personal-agent/recorded-tool.ts";
import type { BackgroundJobs } from "./background-jobs.ts";
import { refusalOfPlaced } from "./job-message-items.ts";
import { PlacedPictureSchema } from "./job-turn-tools.ts";
import { sendPicturesToolName } from "./send-pictures-tool-name.ts";

export const picturesNotSentMessage =
  "The pictures were not sent. Place them in the result of the job.";

const SendPicturesInput = Schema.Struct({
  pictures: Schema.NonEmptyArray(PlacedPictureSchema).pipe(
    Schema.annotate({
      description:
        "One picture comes as one message. More than one picture comes as an album.",
    })
  ),
});

interface SendPicturesServices extends RecordedToolServices {
  readonly backgroundJobs: BackgroundJobs["Service"];
  readonly jobId: string;
  readonly onMessageWaits: () => void;
}

export const sendPicturesTool = ({
  backgroundJobs,
  jobId,
  onMessageWaits,
  ...recording
}: SendPicturesServices) =>
  recordedTool(recording, {
    name: sendPicturesToolName,
    description:
      "Send pictures of this job to the Owner now, while the job goes on. Usually the pictures come with the result. Use this when the Owner wants to follow the work, or when a picture is clearly more useful now than later.",
    inputSchema: SendPicturesInput,
    callClass: "Read",
    failureMessage: picturesNotSentMessage,
    work: Effect.fnUntraced(function* work({ pictures }) {
      const taken = yield* backgroundJobs.pictures.ofJob(jobId);
      const refusal = refusalOfPlaced(pictures, taken);
      if (refusal !== undefined) {
        return yield* new ToolFailed({ message: refusal });
      }
      if (!(yield* backgroundJobs.queuePictures(jobId, pictures))) {
        return yield* new ToolFailed({ message: picturesNotSentMessage });
      }
      onMessageWaits();
      return { sent: pictures.map(({ picture }) => picture) };
    }),
  });
