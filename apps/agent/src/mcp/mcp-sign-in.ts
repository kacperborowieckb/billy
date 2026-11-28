import { Schema } from "effect";

const headerNamePattern = /^[A-Za-z][A-Za-z0-9-]{0,63}$/u;
const valuePrefixPattern = /^[ -~]{0,32}$/u;

const ApiKeyHeaderSchema = Schema.Struct({
  name: Schema.String.pipe(Schema.check(Schema.isPattern(headerNamePattern))),
  valuePrefix: Schema.String.pipe(
    Schema.check(Schema.isPattern(valuePrefixPattern))
  ),
});

export const McpSignInSchema = Schema.TaggedUnion({
  PreRegisteredClient: {},
  ApiKey: { header: Schema.optionalKey(ApiKeyHeaderSchema) },
});

export type McpSignIn = typeof McpSignInSchema.Type;

const bearerHeader = { name: "Authorization", valuePrefix: "Bearer " };

export const credentialHeaderOf = (signIn: McpSignIn | undefined) =>
  signIn?._tag === "ApiKey" ? (signIn.header ?? bearerHeader) : bearerHeader;
