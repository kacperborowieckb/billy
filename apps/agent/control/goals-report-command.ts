import { Console, Effect, Option, Schema } from "effect";
import { Command, Flag } from "effect/cli";

import { IsoTimeSchema } from "../src/edge/iso-time.ts";
import { goalsReportSeedOf } from "./goals-report-seed.ts";
import {
  activeOwnerIds,
  readGoalsReport,
  renderGoalsReport,
} from "./goals-report.ts";
import {
  localWorkerUrl,
  operatorTokenFor,
  operatorTokenSource,
} from "./operator.ts";
import { seedLocalOwner } from "./seed-local-owner.ts";

const release = Flag.String("release").pipe(
  Flag.withDescription(
    "The release date or time in ISO 8601, for example 2026-12-20T09:00:00Z"
  )
);

export const goalsReport = Command.make(
  "goals-report",
  {
    release,
    owner: Flag.String("owner").pipe(
      Flag.withDescription("The Owner Id. Without it, each active Owner."),
      Flag.optional
    ),
    url: Flag.String("url").pipe(
      Flag.withDescription("The Worker URL"),
      Flag.withDefault(localWorkerUrl)
    ),
  },
  ({ release: releaseTime, owner, url }) =>
    Effect.gen(function* goalsReportCommand() {
      const token = yield* operatorTokenFor(url);
      const access = { workerUrl: url, token };
      const ownerIds = Option.isSome(owner)
        ? [owner.value]
        : yield* activeOwnerIds(access);
      for (const ownerId of ownerIds) {
        const report = yield* readGoalsReport({
          ...access,
          ownerId,
          release: releaseTime,
        });
        yield* Console.log(renderGoalsReport(ownerId, report));
      }
    })
).pipe(
  Command.withDescription(
    `Show for each Owner the requests a week before and after a release, the share of useful goal messages, the Goal Help in Briefs, the share of used results of the help that Billy starts alone, the Proactive Messages a day before and after, and the cost a day of the work that Billy starts, through the Worker's Operator routes. It shows counts, costs, and times, and no text of the Owner. ${operatorTokenSource}`
  )
);

export const goalsReportSeed = Command.make(
  "goals-report-seed",
  {
    release,
    owner: Flag.String("owner").pipe(Flag.withDescription("The Owner Id")),
  },
  ({ release: releaseTime, owner }) =>
    Schema.decodeUnknownEffect(IsoTimeSchema)(releaseTime).pipe(
      Effect.flatMap((time) =>
        seedLocalOwner(goalsReportSeedOf({ ownerId: owner, release: time }))
      ),
      Effect.andThen(Console.log("The local Owner has the known numbers."))
    )
).pipe(
  Command.withDescription(
    "Write known requests, goal messages, and costs into the local state of one Owner, to prove goals-report. Stop dev first. It writes only to .wrangler/state of this worktree."
  )
);
