import { spawn } from "node:child_process";
import { once } from "node:events";

import {
  telegramLaunchFields,
  validTelegramLogin,
} from "@repo/billy-page/bench/telegram-login";
import { jobIdParameter, openLiveViewPath } from "@repo/contracts/live-view";
import { Config, Console, Effect, Fiber, Option, Schedule } from "effect";
import { Command, Flag } from "effect/cli";

import { watchLiveView, watchSummaryOf } from "./live-view-watch.ts";
import type { FakeTelegramMessage } from "./local-fakes.ts";
import { callerFolderOf } from "./page-ask.ts";
import { repositoryRoot } from "./workspace.ts";

const pageScript = "packages/billy-page/bench/watch-live-view.ts";

const noViewText = "No live view opened, or it did not end.";

const lastLookOfRequest = "10 seconds";

const buttonCheckInterval = "100 millis";

export interface PhoneView {
  readonly out: string | undefined;
  readonly zoom: boolean;
  readonly stopAt: string | undefined;
}

export interface WatchedJob extends PhoneView {
  readonly workerUrl: string;
  readonly botToken: string;
  readonly telegramUserId: number;
  readonly jobId: string;
}

const loginNow = ({ telegramUserId, botToken }: WatchedJob) =>
  validTelegramLogin({ telegramUserId, botToken, signedAt: new Date() });

const viewOnPhone = async (
  job: WatchedJob,
  folder: string,
  over: AbortSignal
) => {
  const address = new URL(
    `${openLiveViewPath}?${jobIdParameter}=${job.jobId}#${telegramLaunchFields(await loginNow(job))}`,
    job.workerUrl
  );
  const page = spawn(
    process.execPath,
    [
      pageScript,
      "--out",
      folder,
      ...(job.zoom ? ["--zoom"] : []),
      ...(job.stopAt === undefined ? [] : ["--stop-at", job.stopAt]),
    ],
    {
      cwd: repositoryRoot,
      env: { ...process.env, LIVE_VIEW_ADDRESS: address.href },
      stdio: ["pipe", "pipe", "inherit"],
    }
  );
  over.addEventListener("abort", () => page.stdin.end());
  const [lines, [exitCode]] = await Promise.all([
    page.stdout.setEncoding("utf-8").toArray(),
    once(page, "close"),
  ]);
  if (exitCode !== 0) {
    throw new Error(`The recording of the view ended with ${exitCode}`);
  }
  return `The view at phone width, in ${folder}:\n${lines.join("").trim()}`;
};

export const watchedLines = async (job: WatchedJob, over: AbortSignal) => {
  const [record, page] = await Promise.all([
    loginNow(job).then((login) =>
      watchLiveView({
        workerUrl: job.workerUrl,
        authorization: `tma ${login}`,
        jobId: job.jobId,
        isOver: () => over.aborted,
      })
    ),
    job.out === undefined
      ? undefined
      : viewOnPhone(job, callerFolderOf(job.out), over),
  ]);
  return [
    `Live view of the job ${job.jobId}:`,
    ...record.lines.map(
      ({ atMillis, text }) =>
        `  ${((atMillis - record.openedAtMillis) / 1000).toFixed(1)} s  ${text}`
    ),
    ...watchSummaryOf(record),
    ...(page === undefined ? [] : [page]),
  ];
};

const liveViewButtonIn = (messages: readonly FakeTelegramMessage[]) =>
  messages
    .flatMap(({ buttons = [] }) => buttons)
    .flatMap(({ web_app: webApp }) =>
      webApp === undefined ? [] : [new URL(webApp.url)]
    )
    .find(({ pathname }) => pathname === openLiveViewPath);

const watchNewestJob = (
  sentMessages: () => readonly FakeTelegramMessage[],
  job: Omit<WatchedJob, "jobId">,
  over: AbortSignal
) =>
  Effect.sync(() => liveViewButtonIn(sentMessages())).pipe(
    Effect.repeat({
      schedule: Schedule.spaced(buttonCheckInterval),
      until: (button) => button !== undefined,
    }),
    Effect.flatMap((button) =>
      Effect.promise(() =>
        watchedLines(
          {
            ...job,
            jobId: button?.searchParams.get(jobIdParameter) ?? "",
          },
          over
        )
      )
    )
  );

export const watchNewestJobWhen = Effect.fnUntraced(
  function* watchNewestJobWhen(
    asked: PhoneView | undefined,
    sentMessages: () => readonly FakeTelegramMessage[],
    instance: Omit<WatchedJob, "jobId" | keyof PhoneView>
  ) {
    if (asked === undefined) {
      return Effect.succeed<readonly string[]>([]);
    }
    const over = new AbortController();
    const watching = yield* Effect.forkScoped(
      watchNewestJob(sentMessages, { ...instance, ...asked }, over.signal)
    );
    return Fiber.join(watching).pipe(
      Effect.raceFirst(
        Effect.sleep(lastLookOfRequest).pipe(
          Effect.tap(() => Effect.sync(() => over.abort())),
          Effect.andThen(Effect.sleep(lastLookOfRequest)),
          Effect.andThen(Effect.die(new Error(noViewText)))
        )
      )
    );
  }
);

export const liveViewFlags = {
  out: Flag.String("live-view-out").pipe(
    Flag.withDescription(
      "Also open the view in Google Chrome at phone width with touch, and write a video and a picture of each change to this folder"
    ),
    Flag.optional
  ),
  zoom: Flag.Boolean("live-view-zoom").pipe(
    Flag.withDescription(
      "With --live-view-out, tap two times on the first picture, and show the zoom before and after the next picture"
    ),
    Flag.withDefault(false)
  ),
  stopAt: Flag.String("live-view-stop-at").pipe(
    Flag.withDescription(
      "With --live-view-out, tap Stop when the line about the step has these words"
    ),
    Flag.optional
  ),
};

export const liveView = Command.make(
  "live-view",
  {
    url: Flag.String("url").pipe(Flag.withDescription("The URL of the Worker")),
    job: Flag.String("job").pipe(
      Flag.withDescription("The id of the Background Job")
    ),
    telegramUser: Flag.Int("telegram-user").pipe(
      Flag.withDescription("The Telegram user id of the test Owner")
    ),
    ...liveViewFlags,
  },
  ({ url: workerUrl, job: jobId, telegramUser, out, zoom, stopAt }) =>
    Effect.gen(function* liveViewCommand() {
      const lines = yield* Effect.promise(
        watchedLines.bind(
          undefined,
          {
            workerUrl,
            jobId,
            telegramUserId: telegramUser,
            botToken: yield* Config.String("TELEGRAM_BOT_TOKEN"),
            out: Option.getOrUndefined(out),
            zoom,
            stopAt: Option.getOrUndefined(stopAt),
          },
          new AbortController().signal
        )
      );
      yield* Console.log(lines.join("\n"));
    })
).pipe(
  Command.withDescription(
    "Open the live view of one job as the Owner, until the job ends. It prints each line of the view, the time to the first picture, the number of pictures, their delay, and the data. TELEGRAM_BOT_TOKEN holds the bot token of the test Instance, which signs the login."
  )
);
