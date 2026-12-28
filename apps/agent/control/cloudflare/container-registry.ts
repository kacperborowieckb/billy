import { Effect, Schema } from "effect";

import type { AccountApi } from "./cloudflare-api.ts";
import { CloudflareRefused } from "./cloudflare-refused.ts";
import { decodeAnswerText, fetchText } from "./cloudflare-request.ts";

const registryHost = "registry.cloudflare.com";

const registryUrl = `https://${registryHost}`;

const loginMinutes = 15;

const RegistryLoginSchema = Schema.Struct({
  username: Schema.String,
  password: Schema.String,
});

const CatalogSchema = Schema.Struct({
  repositories: Schema.Record(Schema.String, Schema.Array(Schema.String)),
});

export interface RegistryImage {
  readonly repository: string;
  readonly tag: string;
}

const logInToRegistry = (api: AccountApi, permission: "pull" | "push") =>
  api
    .call(
      {
        method: "POST",
        path: `containers/registries/${registryHost}/credentials`,
        body: { expiration_minutes: loginMinutes, permissions: [permission] },
      },
      RegistryLoginSchema
    )
    .pipe(
      Effect.map(({ username, password }) => ({
        Authorization: `Basic ${Buffer.from(`${username}:${password}`).toString("base64")}`,
      }))
    );

const refusalOf = (status: number, detail: string) =>
  new CloudflareRefused({ status, code: undefined, detail });

const nextPageOf = Effect.fnUntraced(function* nextPageOf(
  headers: Headers,
  page: URL
) {
  const link = headers.get("Link")?.match(/<(?<next>[^>]+)>/u)?.groups?.[
    "next"
  ];
  if (link === undefined) {
    return;
  }
  const next = new URL(link, page);
  if (next.origin !== registryUrl) {
    return yield* refusalOf(200, "the next page of the images is not there");
  }
  return next;
});

const isGone = (status: number) => status === 404;

const manifestUrlOf = (api: AccountApi, { repository, tag }: RegistryImage) =>
  new URL(`/v2/${api.account.id}/${repository}/manifests/${tag}`, registryUrl);

const readCatalog = Effect.fnUntraced(function* readCatalog(api: AccountApi) {
  const headers = yield* logInToRegistry(api, "pull");
  const catalog: Record<string, string[]> = {};
  let page: URL | undefined = new URL("/v2/_catalog?tags=true", registryUrl);
  while (page !== undefined) {
    const answer: Effect.Success<ReturnType<typeof fetchText>> =
      yield* fetchText(page, { headers });
    if (answer.status !== 200) {
      return yield* refusalOf(answer.status, "the list of images");
    }
    const { repositories } = yield* decodeAnswerText(CatalogSchema, answer);
    for (const [repository, tags] of Object.entries(repositories)) {
      const known = catalog[repository] ?? [];
      for (const tag of tags) {
        known.push(tag);
      }
      catalog[repository] = known;
    }
    page = yield* nextPageOf(answer.headers, page);
  }
  return catalog;
});

export const listImages = Effect.fnUntraced(function* listImages(
  api: AccountApi,
  repository: string
) {
  const catalog = yield* readCatalog(api);
  const tags = catalog[`${api.account.id}/${repository}`] ?? [];
  return tags.map((tag): RegistryImage => ({ repository, tag }));
});

export const listAllImages = Effect.fnUntraced(function* listAllImages(
  api: AccountApi
) {
  const catalog = yield* readCatalog(api);
  const accountPrefix = `${api.account.id}/`;
  return Object.entries(catalog)
    .filter(([repository]) => repository.startsWith(accountPrefix))
    .flatMap(([repository, tags]) =>
      tags.map((tag): RegistryImage => ({
        repository: repository.slice(accountPrefix.length),
        tag,
      }))
    );
});

const isDeleted = (status: number) => status >= 200 && status < 300;

export const deleteImage = Effect.fnUntraced(function* deleteImage(
  api: AccountApi,
  image: RegistryImage
) {
  const headers = yield* logInToRegistry(api, "push");
  const { status } = yield* fetchText(manifestUrlOf(api, image), {
    method: "DELETE",
    headers,
  });
  if (!isDeleted(status) && !isGone(status)) {
    return yield* refusalOf(status, "the delete of the image");
  }
});
