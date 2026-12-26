import { Effect, Option, Redacted, Schema } from "effect";

import type { CloudflareLoginFailed } from "./cloudflare-login-failed.ts";
import { CloudflareRefused } from "./cloudflare-refused.ts";
import {
  decodeAnswer,
  decodeAnswerText,
  fetchText,
} from "./cloudflare-request.ts";
import type { CloudflareFailure } from "./cloudflare-request.ts";

const apiUrl = "https://api.cloudflare.com/client/v4";

const itemsPerPage = 50;

const AnswerSchema = Schema.Struct({
  success: Schema.Boolean,
  result: Schema.optionalKey(Schema.Unknown),
  result_info: Schema.optionalKey(Schema.Unknown),
  errors: Schema.optionalKey(
    Schema.NullOr(
      Schema.Array(
        Schema.Struct({ code: Schema.Number, message: Schema.String })
      )
    )
  ),
});

const PageInfoSchema = Schema.Struct({ total_count: Schema.Number });

const TokenInfoSchema = Schema.Struct({
  next_page_token: Schema.optionalKey(Schema.String),
});

const CursorInfoSchema = Schema.Struct({
  cursor: Schema.optionalKey(Schema.String),
});

export const AccountSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
});

export type CloudflareAccount = typeof AccountSchema.Type;

export type LoginToken = Effect.Effect<
  Redacted.Redacted,
  CloudflareLoginFailed
>;

export type AccountFailure = CloudflareFailure | CloudflareLoginFailed;

export interface CloudflareCall {
  readonly method: "DELETE" | "GET" | "POST" | "PUT";
  readonly path: string;
  readonly body?: unknown;
}

const callCloudflare = Effect.fnUntraced(function* callCloudflare(
  token: LoginToken,
  { method, path, body }: CloudflareCall
) {
  const answer = yield* fetchText(new URL(`${apiUrl}${path}`), {
    method,
    headers: {
      Authorization: `Bearer ${Redacted.value(yield* token)}`,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const { success, result, result_info, errors } = yield* decodeAnswerText(
    AnswerSchema,
    answer
  );
  if (!success) {
    const error = errors?.[0];
    return yield* new CloudflareRefused({
      status: answer.status,
      code: error?.code,
      detail: error?.message ?? "no reason",
    });
  }
  return { status: answer.status, result, info: result_info };
});

const pagePath = (path: string, page: number) =>
  `${path}?page=${page}&per_page=${itemsPerPage}`;

const readAllPages = Effect.fnUntraced(function* readAllPages<A>(
  token: LoginToken,
  path: string,
  schema: Schema.Codec<A, unknown>
) {
  const items: A[] = [];
  for (let page = 1; ; page += 1) {
    const { result, info, status } = yield* callCloudflare(token, {
      method: "GET",
      path: pagePath(path, page),
    });
    const shown = yield* decodeAnswer(Schema.Array(schema), result, status);
    const { total_count: total } = yield* decodeAnswer(
      PageInfoSchema,
      info,
      status
    );
    items.push(...shown);
    if (shown.length === 0 || items.length >= total) {
      return items;
    }
  }
});

const readAllTokenPages = Effect.fnUntraced(function* readAllTokenPages<A>(
  token: LoginToken,
  path: string,
  schema: Schema.Codec<A, unknown>
) {
  const items: A[] = [];
  let pageToken: string | undefined;
  do {
    const query = new URLSearchParams(
      pageToken === undefined ? {} : { page_token: pageToken }
    );
    const {
      result,
      info,
      status,
    }: Effect.Success<ReturnType<typeof callCloudflare>> =
      yield* callCloudflare(token, {
        method: "GET",
        path: `${path}?${query}`,
      });
    items.push(...(yield* decodeAnswer(Schema.Array(schema), result, status)));
    const next: typeof TokenInfoSchema.Type = yield* decodeAnswer(
      TokenInfoSchema,
      info,
      status
    );
    pageToken = next.next_page_token;
  } while (pageToken !== undefined);
  return items;
});

export const listAccounts = (token: LoginToken) =>
  readAllPages(token, "/accounts", AccountSchema);

export const accountApiOf = (token: LoginToken, account: CloudflareAccount) => {
  const accountPath = `/accounts/${account.id}`;

  const call = <A>(
    { path, ...rest }: CloudflareCall,
    schema: Schema.Codec<A, unknown>
  ) =>
    callCloudflare(token, { ...rest, path: `${accountPath}/${path}` }).pipe(
      Effect.flatMap(({ result, status }) =>
        decodeAnswer(schema, result, status)
      )
    );

  return {
    account,
    call,
    read: <A>(path: string, schema: Schema.Codec<A, unknown>) =>
      call({ method: "GET", path }, schema),
    change: (request: CloudflareCall) =>
      call(request, Schema.Unknown).pipe(Effect.asVoid),
    readPages: <A>(path: string, schema: Schema.Codec<A, unknown>) =>
      readAllPages(token, `${accountPath}/${path}`, schema),
    readTokenPages: <A>(path: string, schema: Schema.Codec<A, unknown>) =>
      readAllTokenPages(token, `${accountPath}/${path}`, schema),
    readCursorPage: Effect.fnUntraced(function* readCursorPage<A>(
      {
        path,
        perPage,
        cursor,
      }: {
        readonly path: string;
        readonly perPage: number;
        readonly cursor?: string | undefined;
      },
      schema: Schema.Codec<A, unknown>
    ) {
      const query = new URLSearchParams({
        per_page: String(perPage),
        ...(cursor === undefined ? {} : { cursor }),
      });
      const { result, info, status } = yield* callCloudflare(token, {
        method: "GET",
        path: `${accountPath}/${path}?${query}`,
      });
      return {
        items: yield* decodeAnswer(Schema.Array(schema), result, status),
        nextCursor: Option.getOrUndefined(
          Schema.decodeUnknownOption(CursorInfoSchema)(info)
        )?.cursor,
      };
    }),
  };
};

export type AccountApi = ReturnType<typeof accountApiOf>;

const missingCodes: ReadonlySet<number | undefined> = new Set(
  Object.values({
    worker: 10_007,
    workflow: 10_200,
    containerApplication: 1609,
    database: 7404,
    bucket: 10_006,
    machineSnapshot: 1000,
  })
);

const r2IsOffCode = 10_042;

const saysMissing = (failure: unknown) =>
  failure instanceof CloudflareRefused &&
  ((failure.status === 404 && missingCodes.has(failure.code)) ||
    failure.code === r2IsOffCode);

export const missingAsNone = <A, E, R>(
  effect: Effect.Effect<A, E, R>
): Effect.Effect<Option.Option<A>, E, R> =>
  effect.pipe(
    Effect.asSome,
    Effect.catchIf(saysMissing, () => Effect.succeedNone)
  );
