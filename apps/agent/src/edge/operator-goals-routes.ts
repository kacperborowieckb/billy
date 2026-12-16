import { DateTime, Effect, Option, Schema } from "effect";

import { Directory } from "../directory/directory.ts";
import { OwnerIdSchema } from "../owner-id.ts";
import { personalAgentFor } from "../personal-agent/personal-agent.ts";
import { GoalsReportRequestSchema } from "./operator-contract.ts";
import type { OwnerList } from "./operator-contract.ts";
import { bearerToken, matchesSecret } from "./secret.ts";

const json = (status: number, body: unknown) => Response.json(body, { status });

export const handleListOwners = Effect.fnUntraced(function* handleListOwners(
  request: Request,
  env: Env
) {
  if (!matchesSecret(bearerToken(request), env.OPERATOR_TOKEN)) {
    return new Response(null, { status: 401 });
  }
  const directory = yield* Directory;
  const owners = yield* directory.listOwners;
  return json(200, { owners } satisfies OwnerList);
});

export const handleReadGoalsReport = Effect.fnUntraced(
  function* handleReadGoalsReport(request: Request, env: Env) {
    if (!matchesSecret(bearerToken(request), env.OPERATOR_TOKEN)) {
      return new Response(null, { status: 401 });
    }
    const query = yield* Schema.decodeUnknownEffect(GoalsReportRequestSchema)(
      Object.fromEntries(new URL(request.url).searchParams)
    ).pipe(Effect.option);
    if (Option.isNone(query)) {
      return json(400, {
        error: "Send the query ownerId, and release as an ISO 8601 time.",
      });
    }
    const ownerId = OwnerIdSchema.make(query.value.ownerId);
    const directory = yield* Directory;
    if (!(yield* directory.hasOwner(ownerId))) {
      return json(404, { error: "The Directory has no such Owner." });
    }
    const report = yield* Effect.tryPromise(async () => {
      const agent = await personalAgentFor(env.PERSONAL_AGENT, ownerId);
      using reports = await agent.operatorReports();
      return await reports.goalsReport(DateTime.formatIso(query.value.release));
    }).pipe(
      Effect.tapError(() => Effect.logError("The goals report was not read")),
      Effect.option
    );
    return Option.isNone(report)
      ? json(502, { error: "The Personal Agent did not answer." })
      : json(200, report.value);
  }
);
