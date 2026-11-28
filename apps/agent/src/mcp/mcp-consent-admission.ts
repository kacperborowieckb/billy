import { DateTime } from "effect";

import type { KeyedQueue } from "./keyed-queue.ts";
import { mcpEntryOf } from "./mcp-catalog.ts";
import type { McpCatalog, McpCatalogEntry } from "./mcp-catalog.ts";
import { logMcpFailure } from "./mcp-failure.ts";
import { usedProofKeyPrefix } from "./oauth-storage-keys.ts";

const usedProofLifetimeMillis = 15 * 60 * 1000;

export interface McpConsentAdmissionDependencies {
  readonly catalog: McpCatalog;
  readonly storage: DurableObjectStorage;
  readonly entryQueue: KeyedQueue;
  readonly isReady: (catalogId: string) => Promise<boolean>;
  readonly isBeingRemoved: (catalogId: string) => Promise<boolean>;
  readonly entryEpochOf: (catalogId: string) => number;
}

type Refusal = "unknown_catalog_entry" | "already_connected" | "unavailable";

export type ConsentCheck =
  | { readonly _tag: "Refused"; readonly outcome: Refusal }
  | { readonly _tag: "Allowed"; readonly entry: McpCatalogEntry };

export const unavailableStart = async (catalogId: string, reason: string) => {
  await logMcpFailure({ phase: "start", reason, catalogId });
  return { outcome: "unavailable" } as const;
};

export class McpConsentAdmission {
  private readonly dependencies: McpConsentAdmissionDependencies;

  constructor(dependencies: McpConsentAdmissionDependencies) {
    this.dependencies = dependencies;
  }

  async check(catalogId: string): Promise<ConsentCheck> {
    const entry = mcpEntryOf(this.dependencies.catalog, catalogId);
    if (entry === undefined) {
      return { _tag: "Refused", outcome: "unknown_catalog_entry" };
    }
    if (await this.dependencies.isReady(catalogId)) {
      return { _tag: "Refused", outcome: "already_connected" };
    }
    if (await this.dependencies.isBeingRemoved(catalogId)) {
      await unavailableStart(catalogId, "being_removed");
      return { _tag: "Refused", outcome: "unavailable" };
    }
    return { _tag: "Allowed", entry };
  }

  epochOf(catalogId: string) {
    return this.dependencies.entryEpochOf(catalogId);
  }

  async claimProof(catalogId: string, proofId: string) {
    const proof = await this.useUpProof(catalogId, proofId);
    if (proof === "unavailable") {
      return unavailableStart(catalogId, "being_removed");
    }
    return proof === "fresh" ? undefined : { outcome: proof };
  }

  private useUpProof(catalogId: string, proofId: string) {
    const { storage, entryQueue, isBeingRemoved } = this.dependencies;
    const key = `${usedProofKeyPrefix}${proofId}`;
    return entryQueue.run(
      catalogId,
      async (): Promise<"fresh" | "proof_used" | "unavailable"> => {
        if (await isBeingRemoved(catalogId)) {
          return "unavailable";
        }
        if ((await storage.get<number>(key)) !== undefined) {
          return "proof_used";
        }
        await storage.put<number>(
          key,
          DateTime.toEpochMillis(DateTime.nowUnsafe()) + usedProofLifetimeMillis
        );
        return "fresh";
      }
    );
  }

  finishInQueue<Outcome>(
    catalogId: string,
    epoch: number,
    work: () => Promise<Outcome>
  ) {
    const { entryQueue, isReady, isBeingRemoved } = this.dependencies;
    return entryQueue.run(catalogId, async () => {
      if (await isReady(catalogId)) {
        return { outcome: "already_connected" } as const;
      }
      if (
        (await isBeingRemoved(catalogId)) ||
        this.epochOf(catalogId) !== epoch
      ) {
        return unavailableStart(catalogId, "removed_during_start");
      }
      return work();
    });
  }
}
