import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { Config, Console, Data, Effect, Schema, Stream } from "effect";
import { Command, Flag } from "effect/cli";

import {
  EngineNameSchema,
  ReportLineSchema,
  siteListRoute,
} from "../browser-sites/site-report.ts";
import type { ReportLine } from "../browser-sites/site-report.ts";
import { sites } from "../browser-sites/sites.ts";
import { operatorPost } from "./operator-request.ts";

const keyVariable = "BROWSER_SITES_KEY";

class SiteListNotRun extends Data.TaggedError("SiteListNotRun")<{
  readonly detail: string;
}> {
  override get message() {
    return `The Worker did not run the site list: ${this.detail}`;
  }
}

const decodeLine = Schema.decodeUnknownEffect(
  Schema.fromJsonString(ReportLineSchema)
);

const renderLine = (line: ReportLine) =>
  line.kind === "connection"
    ? `-- connection ${line.event} at ${line.atSeconds} s ${line.detail}`.trimEnd()
    : [
        line.result.padEnd(7),
        new URL(line.url).host.padEnd(22),
        `${line.seconds} s`.padEnd(7),
        `status ${line.status ?? "none"}`.padEnd(11),
        line.reason,
      ].join("  ");

const saveScreenshot = Effect.fnUntraced(function* saveScreenshot(
  directory: string,
  line: ReportLine
) {
  if (line.kind === "connection" || line.screenshot === undefined) {
    return;
  }
  const file = path.join(directory, `${new URL(line.url).host}.jpg`);
  const image = Buffer.from(line.screenshot, "base64");
  yield* Effect.promise(async () => {
    await mkdir(directory, { recursive: true });
    await writeFile(file, image);
  });
});

const renderSummary = (lines: readonly ReportLine[]) => {
  const results = lines.flatMap((line) =>
    line.kind === "site" ? [line.result] : []
  );
  const drops = lines.filter(
    (line) => line.kind === "connection" && line.event === "dropped"
  ).length;
  const count = (result: (typeof results)[number]) =>
    results.filter((each) => each === result).length;
  return `Opened ${count("opened")} of ${results.length}, blocked ${count("blocked")}, failed ${count("failed")}. Dropped connections: ${drops}.`;
};

export const browserSites = Command.make(
  "browser-sites",
  {
    engine: Flag.Literals("engine", EngineNameSchema.literals).pipe(
      Flag.withDescription("The Browser Engine that opens the sites")
    ),
    url: Flag.String("url").pipe(
      Flag.withDescription("The URL of the deployed trial Worker")
    ),
    screenshots: Flag.String("screenshots").pipe(
      Flag.withDescription("The directory for one screenshot of each site")
    ),
  },
  ({ engine, url, screenshots }) =>
    Effect.gen(function* browserSitesCommand() {
      const token = yield* Config.String(keyVariable);
      const response = yield* operatorPost({
        workerUrl: url,
        path: siteListRoute,
        token,
        body: { engine, sites },
      });
      const { body } = response;
      if (!response.ok || body === null) {
        return yield* new SiteListNotRun({
          detail: `status ${response.status}`,
        });
      }
      const lines = yield* Stream.fromReadableStream({
        evaluate: () => body,
        onError: (cause) => new SiteListNotRun({ detail: String(cause) }),
      }).pipe(
        Stream.decodeText,
        Stream.splitLines,
        Stream.mapEffect((line) => decodeLine(line)),
        Stream.tap((line) =>
          Effect.andThen(
            Console.log(renderLine(line)),
            saveScreenshot(screenshots, line)
          )
        ),
        Stream.runCollect
      );
      yield* Console.log(renderSummary(lines));
    })
).pipe(
  Command.withDescription(
    `Open the ${sites.length} test sites from the deployed browser trial Worker with one Browser Engine, and print one line for each site (opened, blocked, or failed, with the reason) and for each connection event. It uses the network and costs machine time. ${keyVariable} holds the TRIAL_KEY of the Worker.`
  )
);
