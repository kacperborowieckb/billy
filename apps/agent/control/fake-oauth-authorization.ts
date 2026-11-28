import { fakeOAuthSecrets } from "./fake-oauth-secrets.ts";

export const isFakeAuthorizationRequest = (request: Request) =>
  request.method === "GET" &&
  new URL(request.url).pathname.endsWith("/authorize");

export const answerFakeAuthorization = (
  authorization: URL,
  { sendsIssuer }: { readonly sendsIssuer: boolean }
) => {
  const { origin, pathname, searchParams } = authorization;
  if ((searchParams.get("scope") ?? "").trim() === "") {
    return Response.json({ error: "invalid_scope" }, { status: 400 });
  }
  const callback = new URL(searchParams.get("redirect_uri") ?? "");
  callback.search = new URLSearchParams({
    code: fakeOAuthSecrets.authorizationCode,
    state: searchParams.get("state") ?? "",
    ...(sendsIssuer
      ? { iss: `${origin}${pathname.replace(/\/authorize$/u, "")}` }
      : {}),
  }).toString();
  return Response.redirect(callback.toString(), 302);
};

export const answerFakeScopeChallenge = (
  request: Request,
  scope: string | undefined
) =>
  scope === undefined ||
  request.method !== "POST" ||
  request.headers.has("Authorization")
    ? null
    : new Response(null, {
        status: 401,
        headers: { "WWW-Authenticate": `Bearer scope="${scope}"` },
      });
