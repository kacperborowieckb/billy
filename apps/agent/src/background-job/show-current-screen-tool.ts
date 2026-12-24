import { Effect, Option } from "effect";

import type { Files } from "../file/files.ts";
import { NoToolInput } from "../model-gateway/agent-tool.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { RecordedToolServices } from "../personal-agent/recorded-tool.ts";
import type { BackgroundJobs } from "./background-jobs.ts";
import { keepCurrentScreen, screenSourceOfTurn } from "./current-screen.ts";
import type { CurrentScreenServices } from "./current-screen.ts";
import { listedJobOf } from "./list-background-jobs-tool.ts";
import { showCurrentScreenToolName } from "./show-current-screen-tool-name.ts";

export const screenNotShownMessage =
  "The current screen could not be read. Tell the Owner that you cannot show it now.";

export const screenFollowsNotice =
  "Code sends a new picture of the browser after your reply, with one line about the page and the step. You do not see it, so say only that it comes, in a few words.";

export const noBrowserNotice =
  "No page is open in a browser now, so there is no picture. Say so, and say from the list what the running job does. Never offer an earlier picture as the current screen.";

export const noJobNotice =
  "No Background Job runs now, so there is no screen to show. Say so.";

interface ShowScreenServices
  extends RecordedToolServices, CurrentScreenServices {
  readonly files: Files["Service"];
  readonly backgroundJobs: BackgroundJobs["Service"];
}

export const showCurrentScreenTool = ({
  files,
  backgroundJobs,
  browserTaskQueue,
  eventId,
  progress,
  redactor,
}: ShowScreenServices) =>
  recordedTool(
    { eventId, progress, redactor },
    {
      name: showCurrentScreenToolName,
      ability: {
        group: "Background Jobs",
        hint: "Show the Owner the current screen of the browser of a running job.",
      },
      description:
        "Take a new picture of the browser that a running Background Job uses now, when the Owner asks to see what you do, where you are, or the current screen. Code sends it after your reply. It does not stop or slow the job. When no browser is open, it lists the running jobs.",
      inputSchema: NoToolInput,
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
        const jobs = (yield* backgroundJobs.running).map(listedJobOf);
        return {
          screenFollows: false,
          jobs,
          notice: jobs.length === 0 ? noJobNotice : noBrowserNotice,
        };
      }),
    }
  );
