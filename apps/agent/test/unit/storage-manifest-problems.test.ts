import { describe, expect, it } from "vitest";

import { conversationRowKinds } from "../../src/personal-agent/storage-values.ts";
import type {
  StorageEntry,
  Store,
} from "../../src/storage-manifest/storage-entry.ts";
import { storageManifestProblems } from "../../src/storage-manifest/storage-manifest-problems.ts";
import { storageManifest } from "../../src/storage-manifest/storage-manifest.ts";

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

  it("fails for an R2 prefix that has no entry", () => {
    expect(
      storageManifestProblems(
        [],
        [{ kind: "r2-prefix", binding: "FILES", prefix: "owners/{ownerId}/x/" }]
      )
    ).toEqual(["R2 prefix FILES/owners/{ownerId}/x/ has no manifest entry"]);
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

  it("fails for an export of some fields that names no field or gives no reason", () => {
    const entries = [
      entryOf({ export: { kind: "fields", fields: [], reason: "Debug" } }),
      entryOf({
        store: { ...notesStore, name: "turn_traces" },
        export: { kind: "fields", fields: ["record"], reason: " " },
      }),
    ];

    expect(
      storageManifestProblems(entries, [
        notesStore,
        { ...notesStore, name: "turn_traces" },
      ])
    ).toEqual([
      "table personal-agent/notes exports only some fields and names none",
      "table personal-agent/turn_traces exports only some fields and gives no reason",
    ]);
  });

  it("fails for two entries of one store", () => {
    expect(
      storageManifestProblems([entryOf({}), entryOf({})], [notesStore])
    ).toEqual(["table personal-agent/notes has more than one entry"]);
  });
});

describe("The storage manifest as written", () => {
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

const exportOf = (name: string) =>
  storageManifest.find(
    ({ store }) => store.kind === "table" && store.name === name
  )?.export;

describe("The export of Script runs", () => {
  it("lets the Script runs of the Trace and the stored run_script calls leave", () => {
    expect(exportOf("turn_traces")).toMatchObject({
      kind: "fields",
      fields: ["record.steps[].toolCalls[].scriptRun"],
    });
    expect(exportOf("conversation_messages")).toEqual({ kind: "rows" });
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
