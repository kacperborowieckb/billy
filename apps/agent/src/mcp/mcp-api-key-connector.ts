import { Option, Schema } from "effect";

import type { McpCatalogEntry } from "./mcp-catalog.ts";
import { unavailableStart } from "./mcp-consent-admission.ts";
import type { McpConsentAdmission } from "./mcp-consent-admission.ts";
import { forgetExpiredOAuthRecords } from "./mcp-expired-oauth-records.ts";
import { failureReasonOf } from "./mcp-failure.ts";
import type {
  McpApiKeyOutcome,
  McpApiKeyRequest,
  McpConsentOutcome,
} from "./mcp-hub-contract.ts";
import type { McpCompletion } from "./mcp-oauth-completer.ts";
import type { SealedCredentials } from "./sealed-credentials.ts";

export const maxApiKeyCharacters = 4096;

const ApiKeySchema = Schema.Trim.pipe(
  Schema.decodeTo(
    Schema.String.pipe(
      Schema.check(
        Schema.isPattern(/^[!-~]+$/u),
        Schema.isMaxLength(maxApiKeyCharacters)
      )
    )
  )
);

const decodeApiKey = Schema.decodeUnknownOption(ApiKeySchema);

export const apiKeyConsentOf = ({
  displayName,
  serverUrl,
}: McpCatalogEntry): McpConsentOutcome => ({
  outcome: "ready_for_api_key",
  serverName: displayName,
  serverOrigin: new URL(serverUrl).origin,
});

interface ApiKeySignIn {
  readonly entry: McpCatalogEntry;
  readonly ownerId: string;
  readonly credentials: SealedCredentials;
  readonly apiKey: string;
}

export interface McpApiKeyConnectorDependencies {
  readonly admission: McpConsentAdmission;
  readonly storage: DurableObjectStorage;
  readonly ownerId: () => string;
  readonly credentials: (ownerId: string) => Promise<SealedCredentials>;
  readonly closeLive: (catalogId: string) => Promise<void>;
  readonly connect: (
    completion: McpCompletion
  ) => Promise<"connected" | "failed">;
}

export class McpApiKeyConnector {
  private readonly dependencies: McpApiKeyConnectorDependencies;

  constructor(dependencies: McpApiKeyConnectorDependencies) {
    this.dependencies = dependencies;
  }

  async connect(request: McpApiKeyRequest): Promise<McpApiKeyOutcome> {
    const { admission } = this.dependencies;
    const epoch = admission.epochOf(request.catalogId);
    const checked = await admission.check(request.catalogId);
    if (checked._tag === "Refused") {
      return { outcome: checked.outcome };
    }
    const { entry } = checked;
    if (entry.signIn?._tag !== "ApiKey") {
      return unavailableStart(entry.catalogId, "sign_in_with_oauth");
    }
    const apiKey = decodeApiKey(request.apiKey);
    if (Option.isNone(apiKey)) {
      return { outcome: "invalid_api_key" };
    }
    try {
      const ownerId = this.dependencies.ownerId();
      const credentials = await this.dependencies.credentials(ownerId);
      const proof = await admission.useUpProof(
        entry.catalogId,
        request.proofId
      );
      if (proof === "unavailable") {
        return unavailableStart(entry.catalogId, "being_removed");
      }
      if (proof !== "fresh") {
        return { outcome: proof };
      }
      return await admission.finishInQueue(entry.catalogId, epoch, () =>
        this.saveAndConnect({
          entry,
          ownerId,
          credentials,
          apiKey: apiKey.value,
        })
      );
    } catch (error) {
      return unavailableStart(entry.catalogId, failureReasonOf(error));
    }
  }

  private async saveAndConnect({
    entry,
    ownerId,
    credentials,
    apiKey,
  }: ApiKeySignIn): Promise<McpApiKeyOutcome> {
    const { storage, closeLive, connect } = this.dependencies;
    await closeLive(entry.catalogId);
    await forgetExpiredOAuthRecords(storage);
    await credentials.replaceWithApiKey(entry.catalogId, apiKey);
    let outcome: "connected" | "failed" = "failed";
    try {
      outcome = await connect({
        entry,
        ownerId,
        completionId: crypto.randomUUID(),
        accountLabel: undefined,
      });
    } finally {
      if (outcome === "failed") {
        await credentials.forgetApiKey(entry.catalogId);
      }
    }
    return { outcome, serverName: entry.displayName };
  }
}
