import type { RequestListener } from "node:http";

import { readText } from "../fake-http.ts";
import type { LabInstance, LabRoute, LabRoutes } from "./lab-route.ts";
import { isFromOwnPage, isFromThisMachine } from "./own-page-request.ts";
import { pageFileAt } from "./page-files.ts";

const safeHeaders = {
  "Cache-Control": "no-store",
  "Content-Security-Policy":
    "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};

interface ServedAnswer {
  readonly status: number;
  readonly contentType: string;
  readonly text: string;
}

const jsonType = "application/json; charset=utf-8";

const errorAnswer = (status: number, error: string): ServedAnswer => ({
  status,
  contentType: jsonType,
  text: JSON.stringify({ error }),
});

const refused = errorAnswer(
  403,
  "Billy Lab answers only its own page. Type its address in the browser."
);

const notFound = errorAnswer(404, "Billy Lab has no such address.");

const answerOfRoute = async (
  route: LabRoute,
  instance: LabInstance,
  { query, body }: { readonly query: URLSearchParams; readonly body: string }
) => {
  try {
    const { status, json } = await route(instance, query, body);
    return { status, contentType: jsonType, text: json };
  } catch {
    return errorAnswer(502, `No answer from ${instance.workerUrl}.`);
  }
};

const isRouteKey = (
  routes: LabRoutes,
  key: string
): key is keyof LabRoutes & string => Object.hasOwn(routes, key);

export const labListener = (
  instance: LabInstance,
  routes: LabRoutes
): RequestListener => {
  const answerTo = async (
    request: Parameters<RequestListener>[0]
  ): Promise<ServedAnswer> => {
    if (!isFromThisMachine(request.headers)) {
      return refused;
    }
    const url = new URL(`http://localhost${request.url ?? "/"}`);
    const key = `${request.method} ${url.pathname}`;
    if (isRouteKey(routes, key)) {
      const route = routes[key];
      return route !== undefined && isFromOwnPage(request.headers)
        ? await answerOfRoute(route, instance, {
            query: url.searchParams,
            body: await readText(request),
          })
        : refused;
    }
    const file =
      request.method === "GET" ? pageFileAt(url.pathname) : undefined;
    return file === undefined ? notFound : { status: 200, ...file };
  };
  return async (request, response) => {
    const { status, contentType, text } = await answerTo(request);
    response.writeHead(status, {
      ...safeHeaders,
      "Content-Type": contentType,
    });
    response.end(text);
  };
};
