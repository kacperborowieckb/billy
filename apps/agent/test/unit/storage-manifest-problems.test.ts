import { describe, expect, it } from "vitest";

import { conversationRowKinds } from "../../src/personal-agent/storage-values.ts";
import type {
  StorageEntry,
  Store,
} from "../../src/storage-manifest/storage-entry.ts";
import { storageManifestProblems } from "../../src/storage-manifest/storage-manifest-problems.ts";
import { storageManifest } from "../../src/storage-manifest/storage-manifest.ts";
import { wranglerBindingNames } from "../wrangler-binding-names.ts";

const notesStore: Store = {
  kind: "table",
  database: "personal-agent",
  name: "notes",
};

const entryOf = (overrides: Partial<StorageEntry>): StorageEntry => ({
  store: notesStore,
  scope: { kind: "durable-object-per-owner" },
  content: { kind: "fields", fields: ["text"] },
  forget: { treatment: "delete", findBy: ["note_id"] },
  export: { kind: "rows" },
  ...overrides,
});

describe("storageManifestProblems", () => {
  it("accepts a store with an entry that is complete", () => {
    expect(storageManifestProblems([entryOf({})], [notesStore])).toEqual([]);
  });

  it("fails for a store that has no entry", () => {
    expect(storageManifestProblems([], [notesStore])).toEqual([
      "table personal-agent/notes has no manifest entry",
    ]);
  });

  it("fails for an entry that has no store", () => {
    expect(storageManifestProblems([entryOf({})], [])).toEqual([
      "table personal-agent/notes has an entry and no store",
    ]);
  });

  it("fails for an entry with Owner content and no treatment", () => {
    const entry = entryOf({ forget: { findBy: ["note_id"] } });

    expect(storageManifestProblems([entry], [notesStore])).toEqual([
      "table personal-agent/notes has Owner content and no Forget treatment",
    ]);
  });

  it("fails for an entry with no content and no reason", () => {
    const entry = entryOf({
      content: { kind: "none", reason: " " },
      forget: { treatment: "delete", findBy: [] },
    });

    expect(storageManifestProblems([entry], [notesStore])).toEqual([
      "table personal-agent/notes has no content and no reason",
    ]);
  });

  it("fails for a keep treatment with no reason, a cancel with no row ending, and an external store that is not kept", () => {
    const external: Store = { kind: "external", name: "chat" };
    const entries = [
      entryOf({ forget: { treatment: "keep", findBy: [] } }),
      entryOf({
        store: { ...notesStore, name: "schedules" },
        forget: { treatment: "cancel", findBy: [] },
      }),
      entryOf({ store: external, forget: { treatment: "delete", findBy: [] } }),
    ];

    expect(
      storageManifestProblems(entries, [
        notesStore,
        { ...notesStore, name: "schedules" },
      ])
    ).toEqual([
      "table personal-agent/notes keeps its data and gives no reason",
      "table personal-agent/schedules cancels work and does not say what happens to the row",
      "external chat is external and must use the keep treatment",
    ]);
  });

  it("fails for two entries of one store", () => {
    expect(
      storageManifestProblems([entryOf({}), entryOf({})], [notesStore])
    ).toEqual(["table personal-agent/notes has more than one entry"]);
  });
});

describe("The storage manifest as written", () => {
  it("has no problem in its own entries when each store exists", () => {
    const stores = storageManifest
      .map(({ store }) => store)
      .filter(({ kind }) => kind !== "external");

    expect(storageManifestProblems(storageManifest, stores)).toEqual([]);
  });

  it("keeps the external stores of the Forget contract with the keep treatment", () => {
    const externals = storageManifest
      .filter(({ store }) => store.kind === "external")
      .map(({ store }) => (store.kind === "external" ? store.name : ""));

    expect(externals).toEqual(
      expect.arrayContaining([
        "telegram-chat",
        "connection-servers",
        "ai-gateway-and-model-provider-logs",
      ])
    );
  });
});

describe("wranglerBindingNames", () => {
  it("lists Durable Object, database, AI, and Analytics Engine bindings and skips vars", () => {
    expect(
      wranglerBindingNames({
        durable_objects: { bindings: [{ name: "AGENT" }, { name: "HUB" }] },
        d1_databases: [{ binding: "DIRECTORY" }],
        ai: { binding: "AI" },
        analytics_engine_datasets: [{ binding: "METRICS" }],
        r2_buckets: [{ binding: "FILES" }],
        vars: { binding: "NOT_A_BINDING" },
      } as never)
    ).toEqual(["AGENT", "AI", "DIRECTORY", "FILES", "HUB", "METRICS"]);
  });
});

describe("The Forget treatment of Conversation rows", () => {
  it("deletes a Summary row and redacts every other row kind", () => {
    const conversation = storageManifest.find(
      ({ store }) =>
        store.kind === "table" && store.name === "conversation_messages"
    );

    expect(conversation?.forget.treatment).toBe("redact");
    expect(conversation?.forget.rowKindTreatments).toEqual([
      { rowKind: "summary", treatment: "delete" },
    ]);
    expect(conversationRowKinds).toContain("summary");
  });
});
