import { Option, Schema } from "effect";

import type { McpCatalogEntry } from "./mcp-catalog.ts";
import { secretMethodNames } from "./oauth-secret-method.ts";

const OperatorClientSchema = Schema.Struct({
  issuer: Schema.NonEmptyString,
  client_id: Schema.NonEmptyString,
  client_secret: Schema.optionalKey(Schema.NonEmptyString),
  token_endpoint_auth_method: Schema.optionalKey(
    Schema.Literals(secretMethodNames)
  ),
});

export type OperatorClient = typeof OperatorClientSchema.Type;

const OperatorClientsSchema = Schema.fromJsonString(
  Schema.Record(Schema.String, OperatorClientSchema)
);

const decodeOperatorClients = Schema.decodeUnknownOption(
  OperatorClientsSchema,
  { onExcessProperty: "error" }
);

export type OperatorClientLookup =
  | { readonly _tag: "Configured"; readonly client: OperatorClient }
  | { readonly _tag: "NotConfigured" }
  | { readonly _tag: "Unreadable" };

export const operatorClientOf = (
  secret: string | undefined,
  catalogId: string
): OperatorClientLookup => {
  if (secret === undefined || secret.trim() === "") {
    return { _tag: "NotConfigured" };
  }
  const clients = decodeOperatorClients(secret);
  if (Option.isNone(clients)) {
    return { _tag: "Unreadable" };
  }
  const client = clients.value[catalogId];
  return client === undefined
    ? { _tag: "NotConfigured" }
    : { _tag: "Configured", client };
};

export type OperatorClients = (catalogId: string) => OperatorClientLookup;

export const isMcpEntrySetUp = (
  entry: McpCatalogEntry,
  operatorClients: OperatorClients
) =>
  entry.signIn?._tag !== "PreRegisteredClient" ||
  operatorClients(entry.catalogId)._tag === "Configured";
