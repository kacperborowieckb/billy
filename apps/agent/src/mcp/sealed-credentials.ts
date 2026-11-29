import { DateTime, Schema } from "effect";

import { secretMethodNames } from "./oauth-secret-method.ts";
import { open, seal, sealingContextOf } from "./token-seal.ts";
import type { SealKeyring } from "./token-seal.ts";

export const StoredTokensSchema = Schema.Struct({
  access_token: Schema.String,
  token_type: Schema.String,
  refresh_token: Schema.optionalKey(Schema.String),
  expires_in: Schema.optionalKey(Schema.Number),
  scope: Schema.optionalKey(Schema.String),
  expires_at_millis: Schema.optionalKey(Schema.Number),
  server_origin: Schema.optionalKey(Schema.String),
});

export type StoredTokens = typeof StoredTokensSchema.Type;

export type BoundTokens = StoredTokens & { readonly server_origin: string };

export const StoredApiKeySchema = Schema.Struct({
  api_key: Schema.String,
  server_origin: Schema.optionalKey(Schema.String),
});

export type StoredApiKey = typeof StoredApiKeySchema.Type;

export type BoundApiKey = StoredApiKey & { readonly server_origin: string };

export const StoredClientSchema = Schema.Struct({
  client_id: Schema.String,
  client_secret: Schema.optionalKey(Schema.String),
  client_auth_method: Schema.optionalKey(Schema.Literals(["basic", "post"])),
  registration: Schema.optionalKey(Schema.Literal("pre_registered")),
  issuer: Schema.optionalKey(Schema.String),
  registered_auth_method: Schema.optionalKey(
    Schema.Literals(secretMethodNames)
  ),
  redirectUrl: Schema.String,
  tokenEndpoint: Schema.optionalKey(Schema.String),
  revocationEndpoint: Schema.optionalKey(Schema.String),
});

export type StoredClient = typeof StoredClientSchema.Type;

const TokensJsonSchema = Schema.fromJsonString(StoredTokensSchema);
const ClientJsonSchema = Schema.fromJsonString(StoredClientSchema);
const ApiKeyJsonSchema = Schema.fromJsonString(StoredApiKeySchema);

const encodeTokens = Schema.encodeSync(TokensJsonSchema);
const decodeTokens = Schema.decodeUnknownSync(TokensJsonSchema);
const encodeClient = Schema.encodeSync(ClientJsonSchema);
const decodeClient = Schema.decodeUnknownSync(ClientJsonSchema);
const encodeApiKey = Schema.encodeSync(ApiKeyJsonSchema);
const decodeApiKey = Schema.decodeUnknownSync(ApiKeyJsonSchema);

const withExpiry = (tokens: StoredTokens): StoredTokens => {
  const { expires_at_millis: _stale, ...rest } = tokens;
  return tokens.expires_in === undefined
    ? rest
    : {
        ...rest,
        expires_at_millis:
          DateTime.toEpochMillis(DateTime.nowUnsafe()) +
          tokens.expires_in * 1000,
      };
};

const boundTo = (
  tokens: StoredTokens,
  serverOrigin: string | undefined
): StoredTokens => {
  const { server_origin: _other, ...rest } = tokens;
  return serverOrigin === undefined
    ? rest
    : { ...rest, server_origin: serverOrigin };
};

const tokensKey = (catalogId: string) => `tokens:${catalogId}`;
const clientKey = (catalogId: string) => `client:${catalogId}`;

const unboundApiKeyKey = (catalogId: string) => `api-key:${catalogId}`;

const boundApiKeyKey = (catalogId: string) => `bound-api-key:${catalogId}`;

const apiKeyKeys = (catalogId: string) => [
  unboundApiKeyKey(catalogId),
  boundApiKeyKey(catalogId),
];

export const credentialKeysOf = (catalogId: string) => [
  tokensKey(catalogId),
  clientKey(catalogId),
  ...apiKeyKeys(catalogId),
];

export class SealedCredentials {
  private readonly storage: DurableObjectStorage;

  private readonly keyring: SealKeyring;

  private readonly ownerId: string;

  constructor(
    storage: DurableObjectStorage,
    keyring: SealKeyring,
    ownerId: string
  ) {
    this.storage = storage;
    this.keyring = keyring;
    this.ownerId = ownerId;
  }

  private contextOf(catalogId: string, purpose: string) {
    return sealingContextOf(this.ownerId, catalogId, purpose);
  }

  sealVerifier(catalogId: string, nonce: string, verifier: string) {
    return seal(
      this.keyring,
      verifier,
      this.contextOf(catalogId, `verifier:${nonce}`)
    );
  }

  openVerifier(catalogId: string, nonce: string, sealed: string) {
    return open(
      this.keyring,
      sealed,
      this.contextOf(catalogId, `verifier:${nonce}`)
    );
  }

  sealClientSecret(catalogId: string, nonce: string, secret: string) {
    return seal(
      this.keyring,
      secret,
      this.contextOf(catalogId, `client-secret:${nonce}`)
    );
  }

  openClientSecret(catalogId: string, nonce: string, sealed: string) {
    return open(
      this.keyring,
      sealed,
      this.contextOf(catalogId, `client-secret:${nonce}`)
    );
  }

  async sealedEntries(
    catalogId: string,
    tokens: BoundTokens,
    client: StoredClient
  ): Promise<Record<string, string>> {
    return {
      [tokensKey(catalogId)]: await seal(
        this.keyring,
        encodeTokens(withExpiry(tokens)),
        this.contextOf(catalogId, "tokens")
      ),
      [clientKey(catalogId)]: await seal(
        this.keyring,
        encodeClient(client),
        this.contextOf(catalogId, "client")
      ),
    };
  }

  async tokens(catalogId: string): Promise<StoredTokens | undefined> {
    const sealed = await this.storage.get<string>(tokensKey(catalogId));
    return sealed === undefined
      ? undefined
      : decodeTokens(
          await open(this.keyring, sealed, this.contextOf(catalogId, "tokens"))
        );
  }

  async client(catalogId: string): Promise<StoredClient | undefined> {
    const sealed = await this.storage.get<string>(clientKey(catalogId));
    return sealed === undefined
      ? undefined
      : decodeClient(
          await open(this.keyring, sealed, this.contextOf(catalogId, "client"))
        );
  }

  async saveTokens(catalogId: string, tokens: StoredTokens) {
    const previous = await this.tokens(catalogId);
    const refreshToken = tokens.refresh_token ?? previous?.refresh_token;
    await this.storage.put(
      tokensKey(catalogId),
      await seal(
        this.keyring,
        encodeTokens(
          withExpiry(
            boundTo(
              {
                ...tokens,
                ...(refreshToken === undefined
                  ? {}
                  : { refresh_token: refreshToken }),
              },
              previous?.server_origin
            )
          )
        ),
        this.contextOf(catalogId, "tokens")
      )
    );
  }

  async apiKey(catalogId: string): Promise<StoredApiKey | undefined> {
    const bound = await this.storage.get<string>(boundApiKeyKey(catalogId));
    if (bound !== undefined) {
      return decodeApiKey(
        await open(
          this.keyring,
          bound,
          this.contextOf(catalogId, "bound-api-key")
        )
      );
    }
    const unbound = await this.storage.get<string>(unboundApiKeyKey(catalogId));
    return unbound === undefined
      ? undefined
      : {
          api_key: await open(
            this.keyring,
            unbound,
            this.contextOf(catalogId, "api-key")
          ),
        };
  }

  async replaceWithApiKey(catalogId: string, apiKey: BoundApiKey) {
    const sealed = await seal(
      this.keyring,
      encodeApiKey(apiKey),
      this.contextOf(catalogId, "bound-api-key")
    );
    await Promise.all([
      this.storage.delete([
        tokensKey(catalogId),
        clientKey(catalogId),
        unboundApiKeyKey(catalogId),
      ]),
      this.storage.put(boundApiKeyKey(catalogId), sealed),
    ]);
  }

  forgetApiKey(catalogId: string) {
    return this.storage.delete(apiKeyKeys(catalogId));
  }

  forgetSignIn(catalogId: string) {
    return this.storage.delete([
      tokensKey(catalogId),
      ...apiKeyKeys(catalogId),
    ]);
  }
}
