import { Effect, Option, Schema } from "effect";

import type { Files } from "../file/files.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { RecordedToolServices } from "../personal-agent/recorded-tool.ts";
import { backgroundJobsToolName } from "./background-jobs-tool-names.ts";
import type { BackgroundJobOp } from "./background-jobs-tool-names.ts";
import { keepCurrentScreen, screenSourceOfTurn } from "./current-screen.ts";
import type { CurrentScreenServices } from "./current-screen.ts";
import { listedRunningJobs } from "./list-background-jobs-tool.ts";
import type { RunningJobsServices } from "./list-background-jobs-tool.ts";

export const screenNotShownMessage =
  "The current screen could not be read. Tell the Owner that you cannot show it now.";

export const screenFollowsNotice =
  "Code sends a new picture of the browser after your reply, with one line about the page and the step. You do not see it, so say only that it comes, in a few words.";

export const noBrowserNotice =
  "No page is open in a browser now, so there is no picture. Say so, and say from the list what the running job does. Never offer an earlier picture as the current screen.";

export const noJobNotice =
  "No Background Job runs now, so there is no screen to show. Say so.";

const ShowCurrentScreenInput = Schema.Struct({
  op: Schema.Literal("show_screen" satisfies BackgroundJobOp),
});

type ShowScreenServices = RecordedToolServices &
  CurrentScreenServices &
  RunningJobsServices & { readonly files: Files["Service"] };

export const showCurrentScreenTool = ({
  files,
  backgroundJobs,
  browserTaskQueue,
  ownerTimeZone,
  eventId,
  progress,
  redactor,
}: ShowScreenServices) =>
  recordedTool(
    { eventId, progress, redactor },
    {
      name: backgroundJobsToolName,
      description:
        "{}: send a new picture of the browser that a running job uses now, when the Owner asks what you do or where you are.",
      inputSchema: ShowCurrentScreenInput,
      callClass: "Read",
      failureMessage: screenNotShownMessage,
      work: Effect.fnUntraced(function* work() {
        const source = screenSourceOfTurn(eventId);
        const earlier = yield* files.ofSourceEvent(source);
        const screen =
          earlier === undefined
            ? yield* keepCurrentScreen(
                { browserTaskQueue, backgroundJobs },
                source
              )
            : Option.some(earlier);
        if (Option.isSome(screen)) {
          return { screenFollows: true, jobs: [], notice: screenFollowsNotice };
        }
        const jobs = yield* listedRunningJobs({
          backgroundJobs,
          ownerTimeZone,
        });
        return {
          screenFollows: false,
          jobs,
          notice: jobs.length === 0 ? noJobNotice : noBrowserNotice,
        };
      }),
    }
  );
