import { Schema } from "effect";

const scopeTokenPattern = /^[!#-[\]-~]+$/u;
const parameterNamePattern = /^[a-z][a-z0-9_]{0,63}$/u;

const hubParameterNames: ReadonlySet<string> = new Set([
  "client_id",
  "code_challenge",
  "code_challenge_method",
  "redirect_uri",
  "request",
  "request_uri",
  "resource",
  "response_mode",
  "response_type",
  "scope",
  "state",
]);

export const McpAuthorizationRequestSchema = Schema.Struct({
  scopes: Schema.optionalKey(
    Schema.NonEmptyArray(
      Schema.String.pipe(Schema.check(Schema.isPattern(scopeTokenPattern)))
    )
  ),
  parameters: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
});

export type McpAuthorizationRequest = typeof McpAuthorizationRequestSchema.Type;

const refusedParameterNamesOf = ({
  parameters = {},
}: McpAuthorizationRequest) =>
  Object.keys(parameters).filter(
    (name) => !parameterNamePattern.test(name) || hubParameterNames.has(name)
  );

export const authorizationProblemsOf = ({
  catalogId,
  signIn,
  authorizationRequest,
}: {
  readonly catalogId: string;
  readonly signIn?: { readonly _tag: string } | undefined;
  readonly authorizationRequest?: McpAuthorizationRequest | undefined;
}) => {
  if (authorizationRequest === undefined) {
    return [];
  }
  const problems = refusedParameterNamesOf(authorizationRequest).map(
    (name) =>
      `${catalogId} sets the authorization parameter ${name}, which is invalid or which the MCP Hub sets`
  );
  if (signIn?._tag === "ApiKey") {
    problems.push(
      `${catalogId} declares an authorization request, but it signs in with an API key`
    );
  }
  return problems;
};

export const scopeOf = (scopes: readonly string[] | undefined) => {
  const scope = scopes?.filter((token) => token !== "").join(" ");
  return scope === "" ? undefined : scope;
};
