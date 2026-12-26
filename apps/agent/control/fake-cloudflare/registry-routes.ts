import type { FakeImage } from "./account-contents.ts";
import type { FakeAccount } from "./account.ts";
import { answerJson, numberParameter } from "./answers.ts";
import { digestOf, referenceOf } from "./image-reference.ts";
import { whenFound } from "./route.ts";
import type { ChangeCall, Route, RouteCall } from "./route.ts";

const manifestPath = /^(?<reference>[^/]+\/[^/]+)$/u;

const declineRegistry = (
  status: number,
  error: Readonly<Record<string, unknown>>
) => answerJson({ errors: [error] }, status);

export const declineRegistryLogin = () =>
  declineRegistry(401, {
    code: "UNAUTHORIZED",
    message: "authentication required",
    detail: null,
  });

const withImage = whenFound(
  ({ account, reference }) =>
    account.contents.images.find((image) => referenceOf(image) === reference),
  ({ reference }) =>
    declineRegistry(404, {
      code: "MANIFEST_UNKNOWN",
      message: "manifest unknown",
      detail: { Tag: reference.split("/").at(-1) },
    })
);

const repositoriesOf = (account: FakeAccount, images: readonly FakeImage[]) =>
  Object.fromEntries(
    images.map(({ repository }) => [
      `${account.id}/${repository}`,
      images
        .filter((image) => image.repository === repository)
        .map(({ tag }) => tag),
    ])
  );

const listCatalog = ({ account, url }: RouteCall) => {
  const { images } = account.contents;
  const last = url.searchParams.get("last");
  const start =
    images.findIndex(
      (image) => `${account.id}/${referenceOf(image)}` === last
    ) + 1;
  const end = start + numberParameter(url, "n", 1000);
  const shown = images.slice(start, end);
  const answer = answerJson({ repositories: repositoriesOf(account, shown) });
  const lastShown = shown.at(-1);
  if (end < images.length && lastShown !== undefined) {
    const next = new URL(url);
    next.searchParams.set("last", `${account.id}/${referenceOf(lastShown)}`);
    answer.headers.set("Link", `<${next.href}>; rel="next"`);
  }
  return answer;
};

export const catalogRoute: Route = {
  method: "GET",
  path: /^_catalog$/u,
  answer: listCatalog,
};

export const manifestRoutes: readonly Route[] = [
  {
    method: "HEAD",
    path: manifestPath,
    answer: withImage(
      (image) =>
        new Response(null, {
          headers: {
            "Docker-Content-Digest": digestOf(image),
          },
        })
    ),
  },
  {
    method: "DELETE",
    path: manifestPath,
    changes: "image",
    answer: withImage(
      (image, { account: { contents }, change }: ChangeCall) => {
        change(`${image.repository}:${image.tag}`, {
          ...contents,
          images: contents.images.filter((candidate) => candidate !== image),
        });
        return new Response(null, { status: 204 });
      }
    ),
  },
];
