import { Effect, Option, Schema } from "effect";

export interface OperatorMetricSource {
  readonly accountId: string;
  readonly apiToken: string;
  readonly apiBaseUrl: string;
  readonly dataset: string;
  readonly fetch: typeof fetch;
}

export type OperatorMetricSourceResult =
  | { readonly _tag: "NotConfigured" }
  | { readonly _tag: "Invalid"; readonly reason: string }
  | { readonly _tag: "Ready"; readonly source: OperatorMetricSource };

export type OperatorMetricRead<Rows> =
  | { readonly _tag: "NotConfigured" }
  | { readonly _tag: "Unreadable"; readonly reason: string }
  | { readonly _tag: "Read"; readonly rows: Rows };

export const QueriedCount = Schema.Union([
  Schema.Number,
  Schema.NumberFromString,
]);

export const unreadableMetricLabel = (reason: string) =>
  `The Operator metric could not be read: ${reason}`;

const defaultApiBaseUrl = "https://api.cloudflare.com/client/v4";

const isDatasetName = Schema.is(
  Schema.String.pipe(Schema.check(Schema.isPattern(/^[a-z0-9_]+$/u)))
);

const loopbackHosts: ReadonlySet<string> = new Set([
  "127.0.0.1",
  "localhost",
  "[::1]",
]);

const TokenSafeApiUrl = Schema.URLFromString.pipe(
  Schema.check(
    Schema.makeFilter(
      (url: URL) =>
        url.protocol === "https:" ||
        (url.protocol === "http:" && loopbackHosts.has(url.hostname))
    )
  )
);

const tokenMayGoTo = (apiBaseUrl: string) =>
  Option.isSome(Schema.decodeUnknownOption(TokenSafeApiUrl)(apiBaseUrl));

const invalid = (reason: string): OperatorMetricSourceResult => ({
  _tag: "Invalid",
  reason,
});

export const operatorMetricSourceOf = (
  environment: Readonly<Record<string, string | undefined>>,
  dataset: string | undefined,
  fetchImplementation: typeof fetch = fetch
): OperatorMetricSourceResult => {
  const accountId = environment.CLOUDFLARE_ACCOUNT_ID;
  const apiToken = environment.CLOUDFLARE_API_TOKEN;
  if (
    accountId === undefined ||
    accountId === "" ||
    apiToken === undefined ||
    apiToken === ""
  ) {
    return { _tag: "NotConfigured" };
  }
  if (dataset === undefined || !isDatasetName(dataset)) {
    return invalid(
      "the OPERATOR_METRICS binding in wrangler.jsonc has no dataset name of lowercase letters, digits, and underscores"
    );
  }
  const apiBaseUrl = environment.CLOUDFLARE_API_BASE_URL ?? defaultApiBaseUrl;
  if (!tokenMayGoTo(apiBaseUrl)) {
    return invalid(
      "CLOUDFLARE_API_BASE_URL must use https (http only for a loopback address)"
    );
  }
  return {
    _tag: "Ready",
    source: {
      accountId,
      apiToken,
      apiBaseUrl,
      dataset,
      fetch: fetchImplementation,
    },
  };
};

const unreadable = <Rows>(reason: string): OperatorMetricRead<Rows> => ({
  _tag: "Unreadable",
  reason,
});

interface OperatorMetricQuery<Row> {
  readonly sqlOf: (dataset: string) => string;
  readonly rowSchema: Schema.Decoder<Row>;
}

const queryRows = <Row>(
  source: OperatorMetricSource,
  { sqlOf, rowSchema }: OperatorMetricQuery<Row>
) =>
  Effect.tryPromise(async () => {
    const response = await source.fetch(
      `${source.apiBaseUrl}/accounts/${source.accountId}/analytics_engine/sql`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${source.apiToken}` },
        body: `${sqlOf(source.dataset)} FORMAT JSON`,
      }
    );
    return response.ok
      ? {
          status: response.status,
          body: (await response.json()) as unknown,
        }
      : { status: response.status, body: undefined };
  }).pipe(
    Effect.flatMap(({ status, body }) =>
      body === undefined
        ? Effect.succeed(unreadable<readonly Row[]>(`HTTP ${status}`))
        : Schema.decodeUnknownEffect(
            Schema.Struct({ data: Schema.Array(rowSchema) })
          )(body).pipe(
            Effect.map(({ data }): OperatorMetricRead<readonly Row[]> => ({
              _tag: "Read",
              rows: data,
            })),
            Effect.orElseSucceed(() =>
              unreadable<readonly Row[]>("the answer has an unknown shape")
            )
          )
    ),
    Effect.orElseSucceed(() => unreadable<readonly Row[]>("the request failed"))
  );

export const readOperatorMetric = <Row>(
  configured: OperatorMetricSourceResult,
  query: OperatorMetricQuery<Row>
): Effect.Effect<OperatorMetricRead<readonly Row[]>> => {
  if (configured._tag === "NotConfigured") {
    return Effect.succeed({ _tag: "NotConfigured" });
  }
  if (configured._tag === "Invalid") {
    return Effect.succeed(unreadable(configured.reason));
  }
  return queryRows(configured.source, query);
};
