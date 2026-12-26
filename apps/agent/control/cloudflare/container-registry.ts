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

const imageNameOf = (api: AccountApi, { repository }: RegistryImage) =>
  `${registryHost}/${api.account.id}/${repository}`;

export const taggedReferenceOf = (api: AccountApi, image: RegistryImage) =>
  `${imageNameOf(api, image)}:${image.tag}`;

const manifestTypes = [
  "application/vnd.oci.image.manifest.v1+json",
  "application/vnd.oci.image.index.v1+json",
  "application/vnd.docker.distribution.manifest.v2+json",
  "application/vnd.docker.distribution.manifest.list.v2+json",
].join(", ");

export const findPinnedReference = Effect.fnUntraced(
  function* findPinnedReference(api: AccountApi, image: RegistryImage) {
    const login = yield* logInToRegistry(api, "pull");
    const { status, headers } = yield* fetchText(manifestUrlOf(api, image), {
      method: "HEAD",
      headers: { ...login, Accept: manifestTypes },
    });
    if (isGone(status)) {
      return;
    }
    const digest = headers.get("Docker-Content-Digest");
    if (status !== 200 || digest === null) {
      return yield* refusalOf(status, "the digest of the image");
    }
    return `${imageNameOf(api, image)}@${digest}`;
  }
);

export const listImages = Effect.fnUntraced(function* listImages(
  api: AccountApi,
  repository: string
) {
  const headers = yield* logInToRegistry(api, "pull");
  const images: RegistryImage[] = [];
  let page: URL | undefined = new URL("/v2/_catalog?tags=true", registryUrl);
  while (page !== undefined) {
    const answer: Effect.Success<ReturnType<typeof fetchText>> =
      yield* fetchText(page, { headers });
    if (answer.status !== 200) {
      return yield* refusalOf(answer.status, "the list of images");
    }
    const { repositories } = yield* decodeAnswerText(CatalogSchema, answer);
    const tags = repositories[`${api.account.id}/${repository}`] ?? [];
    images.push(...tags.map((tag) => ({ repository, tag })));
    page = yield* nextPageOf(answer.headers, page);
  }
  return images;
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
