import { DateTime, Effect, Option, Schema } from "effect";

import { Directory } from "../directory/directory.ts";
import type { LabRunsPort } from "../lab/lab-runs-port.ts";
import { OwnerIdSchema } from "../owner-id.ts";
import { personalAgentFor } from "../personal-agent/personal-agent.ts";
import { IsoTimeSchema } from "./iso-time.ts";
import { bearerToken, matchesSecret } from "./secret.ts";

const refusal = (status: number, error: string) =>
  Response.json({ error }, { status });

const refusedToInvited =
  "This Owner joined with an Invite, so the Operator can read only their feedback and its runs.";

const contentAnswer = (json: string) =>
  new Response(json, {
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });

const OwnerQuerySchema = Schema.Struct({ ownerId: Schema.NonEmptyString });

const ListQuerySchema = Schema.Struct({
  until: Schema.optionalKey(IsoTimeSchema),
});

const OpenQuerySchema = Schema.Struct({ run: Schema.NonEmptyString });

const CloseQuerySchema = Schema.Struct({ feedback: Schema.NonEmptyString });

type LabRuns = Pick<
  LabRunsPort,
  | "newestRuns"
  | "openedRun"
  | "feedback"
  | "openedFeedbackRun"
  | "closeFeedback"
>;

interface ContentRead<Query> {
  readonly query: Schema.ConstraintDecoder<Query>;
  readonly queryHelp: string;
  readonly read: (runs: LabRuns, query: Query) => Promise<string | undefined>;
  readonly readOfInvited?: (
    runs: LabRuns,
    query: Query
  ) => Promise<string | undefined>;
  readonly nothingFound?: string;
}

const contentRoute = <Query>({
  query,
  queryHelp,
  read,
  readOfInvited,
  nothingFound = "The Owner has no such run.",
}: ContentRead<Query>) =>
  Effect.fnUntraced(function* contentRouteEffect(request: Request, env: Env) {
    if (!matchesSecret(bearerToken(request), env.OPERATOR_TOKEN)) {
      return new Response(null, { status: 401 });
    }
    const sent = Object.fromEntries(new URL(request.url).searchParams);
    const decoded = Option.all({
      owner: Schema.decodeUnknownOption(OwnerQuerySchema)(sent),
      wanted: Schema.decodeUnknownOption(query)(sent),
    });
    if (Option.isNone(decoded)) {
      return refusal(400, queryHelp);
    }
    const { owner, wanted } = decoded.value;
    const ownerId = OwnerIdSchema.make(owner.ownerId);
    const directory = yield* Directory;
    if (!(yield* directory.hasOwner(ownerId))) {
      return refusal(404, "The Directory has no such Owner.");
    }
    const isInvited = yield* directory.joinedWithInvite(ownerId);
    const permittedRead = isInvited ? readOfInvited : read;
    if (permittedRead === undefined) {
      return refusal(403, refusedToInvited);
    }
    const answer = yield* Effect.tryPromise(async () => {
      const agent = await personalAgentFor(env.PERSONAL_AGENT, ownerId);
      using runs = await agent.labRuns();
      return await permittedRead(runs, wanted);
    }).pipe(
      Effect.tapError(() => Effect.logError("The runs were not read")),
      Effect.option
    );
    if (Option.isNone(answer)) {
      return refusal(502, "The Personal Agent did not answer.");
    }
    if (answer.value !== undefined) {
      return contentAnswer(answer.value);
    }
    return permittedRead === read
      ? refusal(404, nothingFound)
      : refusal(403, refusedToInvited);
  });

export const handleListLabRuns = contentRoute({
  query: ListQuerySchema,
  queryHelp:
    "Send the query ownerId, and until as an ISO 8601 time when you set it.",
  read: (runs, { until }) =>
    runs.newestRuns(
      until === undefined ? undefined : DateTime.formatIso(until)
    ),
});

export const handleOpenLabRun = contentRoute({
  query: OpenQuerySchema,
  queryHelp: "Send the query ownerId and run (an id of the list).",
  read: (runs, { run }) => runs.openedRun(run),
  readOfInvited: (runs, { run }) => runs.openedFeedbackRun(run),
});

const readFeedback = (runs: LabRuns) => runs.feedback();

export const handleListFeedback = contentRoute({
  query: Schema.Struct({}),
  queryHelp: "Send the query ownerId.",
  read: readFeedback,
  readOfInvited: readFeedback,
});

const closeOne = async (
  runs: LabRuns,
  { feedback }: typeof CloseQuerySchema.Type
) =>
  (await runs.closeFeedback(feedback))
    ? JSON.stringify({ closed: feedback })
    : undefined;

export const handleCloseFeedback = contentRoute({
  query: CloseQuerySchema,
  queryHelp: "Send the query ownerId and feedback (an id of the list).",
  read: closeOne,
  readOfInvited: closeOne,
  nothingFound: "The Owner has no such feedback.",
});
