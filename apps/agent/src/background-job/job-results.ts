import { and, desc, eq, gte, sql } from "drizzle-orm";
import { DateTime, Effect, Option } from "effect";

import { files } from "../file/file-schema.ts";
import type { WebJob } from "../file/web-job-text.ts";
import type { OwnerId } from "../owner-id.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { jobOfRow } from "./background-job-row.ts";
import { backgroundJobs } from "./background-job-schema.ts";
import { resultFileSourceSuffix } from "./job-result-file.ts";
import type { EarlierResult } from "./job-start-context.ts";
import type { JobTrust } from "./job-trust.ts";

const readOutsideTextOnlyFromTheWeb = ({
  mayHoldPrivateText,
  gotUntrustedFileText,
  ownAccountsRead,
}: JobTrust) =>
  !mayHoldPrivateText && !gotUntrustedFileText && ownAccountsRead.length === 0;

export const jobResultQueriesOf = (
  database: AgentStorage["Service"]["database"],
  ownerId: OwnerId
) => {
  const newestResultsSince = (since: DateTime.Utc, count: number) =>
    database
      .select({ fileId: files.fileId, name: files.name })
      .from(backgroundJobs)
      .innerJoin(
        files,
        eq(
          files.sourceEventId,
          sql`${backgroundJobs.jobId} || ${resultFileSourceSuffix}`
        )
      )
      .where(
        and(
          eq(backgroundJobs.ownerId, ownerId),
          eq(backgroundJobs.status, "done"),
          gte(backgroundJobs.endedAt, DateTime.formatIso(since))
        )
      )
      .orderBy(desc(backgroundJobs.endedAt))
      .limit(count)
      .pipe(Effect.map((rows): readonly EarlierResult[] => rows.toReversed()));

  const webJobOf = (jobId: string) =>
    database
      .select()
      .from(backgroundJobs)
      .where(
        and(eq(backgroundJobs.jobId, jobId), eq(backgroundJobs.status, "done"))
      )
      .pipe(
        Effect.map(([row]) =>
          Option.fromUndefinedOr(row).pipe(
            Option.map(jobOfRow),
            Option.filter(({ trust }) => readOutsideTextOnlyFromTheWeb(trust)),
            Option.map(({ trust, foundUrls }): WebJob => ({
              trustLevel: trust.trustLevel,
              sources: trust.sourceConnections,
              links: foundUrls,
            }))
          )
        )
      );

  return { newestResultsSince, webJobOf };
};
