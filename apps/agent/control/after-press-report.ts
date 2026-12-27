import { Console, Effect } from "effect";

import { sendAfterPress, sentLine } from "./after-press.ts";
import type { AfterPress } from "./after-press.ts";
import { ownerReportLines } from "./owner-report-lines.ts";

const printStoppedStep = Effect.fnUntraced(function* printStoppedStep({
  fakes,
  ownerId,
  secrets,
  workerUrl,
}: AfterPress) {
  yield* Console.log(
    [
      "A step after the press failed. All Telegram messages of this run:",
      ...fakes.sentTelegramMessages().map(sentLine),
    ].join("\n")
  );
  const report = yield* ownerReportLines({
    failures: true,
    traces: true,
    workerUrl: workerUrl.origin,
    token: secrets.OPERATOR_TOKEN,
    ownerId,
  });
  yield* Console.log(report.join("\n"));
});

export const sendAfterPressOrReport = (afterPress: AfterPress) =>
  sendAfterPress(afterPress).pipe(
    Effect.tapError(() => Effect.ignore(printStoppedStep(afterPress)))
  );
