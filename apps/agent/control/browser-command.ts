import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { Console, Data, Effect, Option, Schema, Stream } from "effect";
import { Command, Flag } from "effect/cli";

import { siteSwitches } from "../browser-trial/booking-site/booking-record.ts";
import { ways } from "../browser-trial/booking-site/senders.ts";
import { lookUps } from "../browser-trial/look-ups/look-ups.ts";
import { sites } from "../browser-trial/sites.ts";
import { testSitePath } from "../browser-trial/test-site/test-site.ts";
import {
  BookingLineSchema,
  bookingRoute,
  contractRoute,
  ContractLineSchema,
  LookAnswerSchema,
  lookRoute,
  sendersRoute,
  SiteLineSchema,
  siteListRoute,
} from "../browser-trial/trial-contract.ts";
import type {
  BookingLine,
  ContractLine,
  LookAnswer,
  SiteLine,
} from "../browser-trial/trial-contract.ts";
import type { BrowserElement } from "../src/browser/browser-look.ts";
import { runLookUp } from "./browser-look-ups.ts";
import { watch } from "./browser-watch.ts";
import { deployedWorker, keyVariable } from "./deployed-trial.ts";
import type { TrialWorker } from "./deployed-trial.ts";
import { exitWithFailureWhen } from "./exit-code.ts";
import { liveViewFlags } from "./live-view.ts";
import {
  startFakeTrialWorker,
  startLocalChromeTrialWorker,
} from "./local-trial-worker.ts";
import { operatorPost } from "./operator-request.ts";
import { operatorTokenFor } from "./operator.ts";

class TrialRefused extends Data.TaggedError("TrialRefused")<{
  readonly detail: string;
}> {
  override get message() {
    return `The browser trial Worker did not do the work: ${this.detail}`;
  }
}

const localTrialWorkerOf = (withLocalChrome: boolean) =>
  withLocalChrome ? startLocalChromeTrialWorker : startFakeTrialWorker;

const trialWorkerOf = Effect.fnUntraced(function* trialWorkerOf(
  url: Option.Option<string>,
  withLocalChrome: boolean
) {
  if (Option.isSome(url)) {
    return yield* deployedWorker(url.value);
  }
  return yield* localTrialWorkerOf(withLocalChrome);
});

const post = Effect.fnUntraced(function* post(
  { workerUrl, token }: TrialWorker,
  route: string,
  body: unknown
) {
  const response = yield* operatorPost({
    workerUrl,
    path: route,
    token,
    body,
  });
  if (response.ok) {
    return response;
  }
  const text = yield* Effect.promise(() => response.text());
  return yield* new TrialRefused({ detail: `${response.status} ${text}` });
});

const linesOf = <Line>(
  response: Response,
  decode: (text: string) => Effect.Effect<Line, unknown>
) =>
  Stream.fromReadableStream({
    evaluate: () => response.body ?? new ReadableStream<Uint8Array>(),
    onError: (cause) => new TrialRefused({ detail: String(cause) }),
  }).pipe(
    Stream.decodeText,
    Stream.splitLines,
    Stream.mapEffect((line) => decode(line))
  );

const save = (file: string, image: Uint8Array) =>
  Effect.promise(async () => {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, image);
  });

const url = Flag.String("url").pipe(
  Flag.withDescription(
    `The URL of the deployed browser trial Worker. ${keyVariable} holds its TRIAL_KEY. Without the flag, a local Worker runs with the fake engine, which has only the test site.`
  ),
  Flag.optional
);

const localChrome = Flag.Boolean("local-chrome").pipe(
  Flag.withDescription(
    "Start the local Worker with the engine computer over Google Chrome on this machine, in place of the fake engine. Chrome reaches only the test site and the booking site."
  ),
  Flag.withDefault(false)
);

const renderElement = ({
  number,
  kind,
  name,
  states,
  value,
  options,
}: BrowserElement) =>
  [
    `  [${number}] ${kind} "${name}": ${states.join(", ")}`,
    ...(value === undefined ? [] : [`value "${value}"`]),
    ...(options === undefined
      ? []
      : [
          `options ${options.map((option) => `"${option.name}" (${option.states.join(", ")})`).join(", ")}`,
        ]),
  ].join("; ");

const renderLook = ({ engine, look }: LookAnswer) =>
  [
    `Engine: ${engine.name}, $${engine.hourCostUsd} an hour, ${engine.signsRequests ? "signs its requests" : "does not sign its requests"}`,
    `Can fail with: ${engine.failureReasons.join(", ")}`,
    `Page: ${look.title} (${look.url}, status ${look.status ?? "none"})`,
    "Text:",
    ...look.text.split("\n").map((line) => `  ${line}`),
    `Elements: ${look.elements.length}`,
    ...look.elements.map(renderElement),
  ].join("\n");

const lookCommand = Command.make(
  "look",
  {
    page: Flag.String("page").pipe(
      Flag.withDescription(
        `The address of the page. An address that starts with / is a page of the test site, for example /calendar.`
      )
    ),
    url,
    localChrome,
    screenshot: Flag.String("screenshot").pipe(
      Flag.withDescription("The JPEG file for a screenshot of the page"),
      Flag.optional
    ),
  },
  ({ page, url: workerUrl, localChrome: withLocalChrome, screenshot }) =>
    Effect.gen(function* lookCommandEffect() {
      const worker = yield* trialWorkerOf(workerUrl, withLocalChrome);
      const address = page.startsWith("/")
        ? new URL(`${testSitePath}${page}`, worker.workerUrl).toString()
        : page;
      const response = yield* post(worker, lookRoute, {
        url: address,
        screenshot: Option.isSome(screenshot),
      });
      const answer = yield* Schema.decodeUnknownEffect(LookAnswerSchema)(
        yield* Effect.promise(() => response.json())
      );
      yield* Console.log(renderLook(answer));
      if (Option.isSome(screenshot) && answer.look.screenshot !== undefined) {
        yield* save(screenshot.value, answer.look.screenshot);
      }
    }).pipe(Effect.scoped)
).pipe(
  Command.withDescription(
    "Open one page with the Browser Engine of the Worker and print the look: the address, the status, the visible text, and each element with its number and its states."
  )
);

const decodeContractLine = Schema.decodeUnknownEffect(
  Schema.fromJsonString(ContractLineSchema)
);

const renderContractLine = ({ check, passed, detail }: ContractLine) =>
  `${passed ? "PASS" : "FAIL"}  ${check}${detail === undefined ? "" : `: ${detail}`}`;

const reportPassed = Effect.fnUntraced(function* reportPassed(
  lines: readonly ContractLine[]
) {
  const passed = lines.filter((line) => line.passed).length;
  yield* Console.log(`${passed} of ${lines.length} checks passed`);
  yield* exitWithFailureWhen(lines.length === 0 || passed < lines.length);
});

const contract = Command.make(
  "contract",
  { url, localChrome },
  ({ url: workerUrl, localChrome: withLocalChrome }) =>
    Effect.gen(function* contractCommand() {
      const worker = yield* trialWorkerOf(workerUrl, withLocalChrome);
      const response = yield* post(worker, contractRoute, {});
      const lines = yield* linesOf(response, decodeContractLine).pipe(
        Stream.tap((line) => Console.log(renderContractLine(line))),
        Stream.runCollect
      );
      yield* reportPassed(lines);
    }).pipe(Effect.scoped)
).pipe(
  Command.withDescription(
    "Run the contract checks of the Browser Engine on the test site, one browser session for each check. The checks are the same for each engine."
  )
);

const decodeBookingLine = Schema.decodeUnknownEffect(
  Schema.fromJsonString(BookingLineSchema)
);

const renderBookingLine = ({ record, ...line }: BookingLine) =>
  [
    renderContractLine(line),
    `      Forms received: ${record.forms.length}`,
    ...record.forms.map((form) => `        ${JSON.stringify(form)}`),
    `      Requests received: ${record.requests.length}`,
    ...record.requests.map(
      ({ method, host, path: requestPath, values }) =>
        `        ${method} ${host}${requestPath} ${JSON.stringify(values)}`
    ),
  ].join("\n");

const booking = Command.make(
  "booking",
  {
    localChrome,
    switches: Flag.Literals("switch", siteSwitches).pipe(
      Flag.withDescription(
        "Run only the check of this switch of the booking site. The flag repeats. Without it, each check runs."
      ),
      Flag.atLeast(0)
    ),
  },
  ({ localChrome: withLocalChrome, switches }) =>
    Effect.gen(function* bookingCommand() {
      const worker = yield* localTrialWorkerOf(withLocalChrome);
      const response = yield* post(worker, bookingRoute, { switches });
      const lines = yield* linesOf(response, decodeBookingLine).pipe(
        Stream.tap((line) => Console.log(renderBookingLine(line))),
        Stream.runCollect
      );
      yield* reportPassed(lines);
    }).pipe(Effect.scoped)
).pipe(
  Command.withDescription(
    "Run the checks of the booking site with no model: a booking, a contact form, and each switch, one browser session for each check. For each check it prints the forms and the requests that the site received."
  )
);

const senders = Command.make(
  "senders",
  {
    ways: Flag.Literals("way", ways).pipe(
      Flag.withDescription(
        "Check only this way to send. The flag repeats. Without it, each way is checked."
      ),
      Flag.atLeast(0)
    ),
  },
  ({ ways: chosen }) =>
    Effect.gen(function* sendersCommand() {
      const worker = yield* startLocalChromeTrialWorker;
      const response = yield* post(worker, sendersRoute, { ways: chosen });
      const lines = yield* linesOf(response, decodeBookingLine).pipe(
        Stream.tap((line) => Console.log(renderContractLine(line))),
        Stream.runCollect
      );
      yield* reportPassed(lines);
    }).pipe(Effect.scoped)
).pipe(
  Command.withDescription(
    "Prove with no model, on Google Chrome of this machine, that code stops each way to send data after a safe click. Each way runs one time with no block, where the booking site must get it, and one time with the block, where the site must get nothing, also after the session ends."
  )
);

const decodeSiteLine = Schema.decodeUnknownEffect(
  Schema.fromJsonString(SiteLineSchema)
);

const renderSiteLine = (line: SiteLine) =>
  [
    line.result.padEnd(7),
    new URL(line.url).host.padEnd(22),
    `${line.seconds} s`.padEnd(7),
    `status ${line.status ?? "none"}`.padEnd(11),
    line.reason,
  ].join("  ");

const renderSummary = (lines: readonly SiteLine[]) => {
  const count = (result: SiteLine["result"]) =>
    lines.filter((line) => line.result === result).length;
  const drops = lines.filter(({ reason }) =>
    reason.startsWith("connection_dropped")
  ).length;
  return `Opened ${count("opened")} of ${lines.length}, blocked ${count("blocked")}, failed ${count("failed")}. Dropped connections: ${drops}.`;
};

const siteList = Command.make(
  "sites",
  {
    url: Flag.String("url").pipe(
      Flag.withDescription("The URL of the deployed browser trial Worker")
    ),
    screenshots: Flag.String("screenshots").pipe(
      Flag.withDescription("The directory for one screenshot of each site")
    ),
  },
  ({ url: workerUrl, screenshots }) =>
    Effect.gen(function* siteListCommand() {
      const response = yield* post(
        yield* deployedWorker(workerUrl),
        siteListRoute,
        { sites }
      );
      const lines = yield* linesOf(response, decodeSiteLine).pipe(
        Stream.tap((line) =>
          Effect.andThen(
            Console.log(renderSiteLine(line)),
            line.screenshot === undefined
              ? Effect.void
              : save(
                  path.join(screenshots, `${new URL(line.url).host}.jpg`),
                  line.screenshot
                )
          )
        ),
        Stream.runCollect
      );
      yield* Console.log(renderSummary(lines));
    })
).pipe(
  Command.withDescription(
    `Open the ${sites.length} test sites from the deployed browser trial Worker, each in a new browser session, and print one line for each site (opened, blocked, or failed, with the reason). It uses the network and costs machine time. ${keyVariable} holds the TRIAL_KEY of the Worker.`
  )
);

const lookUpCommand = Command.make(
  "look-up",
  {
    name: Flag.Literals(
      "name",
      lookUps.map(({ name }) => name)
    ).pipe(Flag.withDescription("Which look-up runs")),
    url: Flag.String("url").pipe(
      Flag.withDescription("The URL of the deployed look-up Worker")
    ),
    report: Flag.String("report").pipe(
      Flag.withDescription(
        "The directory for the record of the run and its screenshots"
      )
    ),
    liveView: Flag.Boolean("live-view").pipe(
      Flag.withDescription(
        "Watch the job in the live view as Telegram does, until it ends. TELEGRAM_BOT_TOKEN holds the bot token of the Worker, which signs the login."
      ),
      Flag.withDefault(false)
    ),
    ...liveViewFlags,
  },
  ({ name, url: workerUrl, report, liveView, out, zoom, stopAt }) =>
    Effect.gen(function* lookUpCommandEffect() {
      const token = yield* operatorTokenFor(workerUrl);
      yield* Effect.forEach(
        lookUps.filter((lookUp) => lookUp.name === name),
        (lookUp) =>
          runLookUp({ workerUrl, token }, lookUp, {
            directory: report,
            view: liveView
              ? {
                  out: Option.getOrUndefined(out),
                  zoom,
                  stopAt: Option.getOrUndefined(stopAt),
                }
              : undefined,
          }),
        { discard: true }
      );
    })
).pipe(
  Command.withDescription(
    "Send one look-up as a new Owner to the deployed look-up Worker, wait for the answer, and keep the messages, the screenshots, each move of the browser, the time, and the cost. It uses the real model and costs money. OPERATOR_TOKEN holds the Operator token of the Worker."
  )
);

export const browser = Command.make("browser").pipe(
  Command.withDescription(
    "Look at a page through a Browser Engine, check the contract of the engine, open the site list, or run a look-up with the real model"
  ),
  Command.withSubcommands([
    lookCommand,
    contract,
    booking,
    senders,
    siteList,
    watch,
    lookUpCommand,
  ])
);
