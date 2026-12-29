import { Option, Result, Schema } from "effect";

import { configuredRoutesOf } from "../../../src/lab/tried-model.ts";
import type { TryModelAccess } from "../../../src/lab/tried-model.ts";
import {
  MomentToKeepSchema,
  TryIdSchema,
  TryRequestSchema,
} from "../../../src/lab/try-schema.ts";
import type { TryModels } from "../../../src/lab/try-schema.ts";
import type { LabAnswer, LabRoutes } from "../lab-route.ts";
import { keptMomentsIn } from "./kept-moments.ts";
import { makeTries } from "./tries.ts";

const answer = (status: number, body: unknown): Promise<LabAnswer> =>
  Promise.resolve({ status, json: JSON.stringify(body) });

const problem = (status: number, error: string) => answer(status, { error });

const withBody = <Body>(
  body: string,
  schema: Schema.ConstraintDecoder<Body>,
  use: (decoded: Body) => Promise<LabAnswer>
) =>
  Schema.decodeUnknownResult(Schema.fromJsonString(schema))(body).pipe(
    Result.match({
      onFailure: (issue) =>
        problem(400, `The Lab cannot read this input: ${issue}`),
      onSuccess: use,
    })
  );

const noTry = () =>
  problem(404, "The Lab has no such try. Make the plan again.");

const noMoment = () => problem(404, "The Lab has no such kept Moment.");

export interface TrySettings {
  readonly access: TryModelAccess;
  readonly momentsFolder: string;
}

export const tryRoutes = ({
  access,
  momentsFolder,
}: TrySettings): LabRoutes => {
  const tries = makeTries(access);
  const keptMoments = keptMomentsIn(momentsFolder);
  return {
    "GET /api/try-models": () =>
      answer(200, {
        isFake: access.isFake,
        configured: [
          ...new Set(
            configuredRoutesOf(access.routes).map(({ model }) => model)
          ),
        ],
      } satisfies TryModels),
    "POST /api/try-plan": (_instance, _query, body) =>
      withBody(body, TryRequestSchema, (request) =>
        tries.plan(request).pipe(
          Result.match({
            onFailure: (error) => problem(400, error),
            onSuccess: (plan) => answer(200, plan),
          })
        )
      ),
    "POST /api/try-start": (_instance, _query, body) =>
      withBody(body, TryIdSchema, ({ id }) =>
        tries.start(id) ? answer(200, { id }) : noTry()
      ),
    "POST /api/try-stop": (_instance, _query, body) =>
      withBody(body, TryIdSchema, ({ id }) =>
        tries.stop(id) ? answer(200, { id }) : noTry()
      ),
    "GET /api/try": (_instance, query) => {
      const progress = tries.progress(query.get("id") ?? "");
      return progress === undefined ? noTry() : answer(200, progress);
    },
    "GET /api/kept-moments": () => answer(200, keptMoments.list()),
    "GET /api/kept-moment": (_instance, query) =>
      Option.match(keptMoments.read(query.get("id") ?? ""), {
        onNone: noMoment,
        onSome: (kept) => answer(200, kept),
      }),
    "POST /api/keep-moment": (_instance, _query, body) =>
      withBody(body, MomentToKeepSchema, (moment) =>
        answer(200, { id: keptMoments.keep(moment) })
      ),
    "POST /api/delete-moment": (_instance, _query, body) =>
      withBody(body, TryIdSchema, ({ id }) =>
        keptMoments.remove(id) ? answer(200, { id }) : noMoment()
      ),
  };
};
