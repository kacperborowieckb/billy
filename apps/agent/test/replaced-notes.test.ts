import { env, runInDurableObject } from "cloudflare:test";
import { sql } from "drizzle-orm";
import { DateTime, Effect, Layer } from "effect";
import { beforeEach, describe, expect, it } from "vitest";

import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { freezeSources } from "../src/code-mode/script-sources.ts";
import { Files } from "../src/file/files.ts";
import { forgetPreviewToolName } from "../src/forget/forget-preview-tool.ts";
import { Journal } from "../src/journal/journal.ts";
import { noteRecordsOf } from "../src/notes/note-records.ts";
import type { NoteReplacement } from "../src/notes/note-state.ts";
import { Notes } from "../src/notes/notes.ts";
import { updateNoteToolName } from "../src/notes/update-note-tool.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { AgentStorage } from "../src/personal-agent/agent-storage.ts";
import personalAgentMigrations from "../src/personal-agent/migrations/migrations.js";
import { openItemsOf } from "../src/personal-agent/open-items.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import type { OwnerPreferences } from "../src/preferences/owner-preferences.ts";
import { ChangeUndos, listReceiptCalls } from "../src/receipt/change-undos.ts";
import { undoReceiptItemToolName } from "../src/receipt/undo-receipt-item-tool.ts";
import { Routines } from "../src/routine/routines.ts";
import { Schedules } from "../src/schedule/schedules.ts";
import { advanceUntil, useFakeClock } from "./fake-clock.ts";
import {
  fakeModel,
  fakeTelegram,
  fakeUntappedTools,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import {
  conversationRow,
  everyStoreText,
  execute,
  keepNote,
  rowsOf,
  tapApprove,
} from "./forget-test-agent.ts";
import { ownerInWarsaw } from "./owner-with-data.ts";
import { addOwner, telegramWebhook, textUpdate } from "./telegram-requests.ts";

const oldText = "Parcel code is 1111 for Ana";
const oldNoteEventId = "old-note-event";
const newText = "Parcel code is 2222 for Ana, Monday";
const friendText = "Ana lives in Gdynia";

type AgentServices =
  | Notes
  | ChangeUndos
  | AgentStorage
  | Schedules
  | Journal
  | Files
  | OwnerPreferences
  | Routines;

const inAgent = async <A>(
  ownerId: string,
  effect: Effect.Effect<A, unknown, AgentServices>
) => {
  const agent = await personalAgentFor(
    env.PERSONAL_AGENT,
    OwnerIdSchema.make(ownerId)
  );
  return runInDurableObject(agent, (instance) =>
    instance.runtime.runPromise(effect)
  );
};

const withNotes = <A>(
  ownerId: string,
  use: (notes: Notes["Service"]) => Effect.Effect<A, unknown>
) => inAgent(ownerId, Notes.pipe(Effect.flatMap(use)));

const keep = (
  ownerId: string,
  text: string,
  options: {
    readonly linkedNoteIds?: readonly string[];
    readonly openLoopKind?: string;
  } = {}
) =>
  withNotes(ownerId, (notes) =>
    notes
      .capture({
        text,
        linkedNoteIds: options.linkedNoteIds,
        openLoop:
          options.openLoopKind === undefined
            ? undefined
            : { kind: options.openLoopKind },
        source: {
          eventId: text === oldText ? oldNoteEventId : crypto.randomUUID(),
          channel: "telegram",
          conversationId: "1",
          channelMessageId: "1",
          trustLevel: "owner",
        },
      })
      .pipe(Effect.map(({ note }) => note.noteId))
  );

const replace = (ownerId: string, noteId: string, replacedByNoteId: string) =>
  withNotes(ownerId, (notes) =>
    notes.replace({ noteId, replacedByNoteId, eventId: "night" })
  );

const replacementOf = async (
  ownerId: string,
  noteId: string,
  replacedByNoteId: string
): Promise<NoteReplacement> => {
  const replaced = await replace(ownerId, noteId, replacedByNoteId);
  if (replaced._tag === "Refused") {
    throw new Error(`The replace was refused: ${replaced.reason}`);
  }
  return replaced.replacement;
};

const recall = (ownerId: string, replacement: NoteReplacement) =>
  withNotes(ownerId, (notes) =>
    notes.restoreReplacedIfUnchanged(replacement, "undo-turn")
  );

const searched = (ownerId: string, query: string, limit = 5) =>
  withNotes(ownerId, (notes) =>
    notes
      .search({ query, limit })
      .pipe(Effect.map((found) => found.map(({ text }) => text)))
  );

const notesAndLinksOf = async (ownerId: string) => ({
  notes: await rowsOf(ownerId, "SELECT * FROM notes ORDER BY note_id"),
  links: await rowsOf(
    ownerId,
    "SELECT * FROM note_links ORDER BY from_note_id, to_note_id"
  ),
});

const seedPair = async (userId: number) => {
  const ownerId = await addOwner(userId);
  const friend = await keep(ownerId, friendText);
  const older = await keep(ownerId, oldText, { linkedNoteIds: [friend] });
  const newer = await keep(ownerId, newText);
  return { ownerId, friend, older, newer };
};

type NonReader =
  | "capture"
  | "update"
  | "replace"
  | "restoreReplacedIfUnchanged"
  | "restoreIfUnchanged"
  | "removeIfUnchanged"
  | "closeOpenLoop"
  | "reopenOpenLoop"
  | "captureStateOf"
  | "closedInEvent"
  | "closedOpenLoopText"
  | "isUnchangedSinceReplace"
  | "isUnchangedSinceEdit"
  | "isUnchangedSinceCapture"
  | "isUnchangedSinceClose";

type StoreReader = Exclude<keyof Notes["Service"], NonReader>;

interface SeededIds {
  readonly friend: string;
  readonly older: string;
}

type Read = (
  notes: Notes["Service"],
  ids: SeededIds
) => Effect.Effect<unknown, unknown, AgentServices>;

const storeReaders: Readonly<Record<StoreReader, Read>> = {
  search: (notes) => notes.search({ query: "Ana", limit: 20 }),
  listLinked: (notes, { friend }) => notes.listLinked(friend, 0),
  listOpenLoops: (notes) => notes.listOpenLoops({ offset: 0, limit: 20 }),
  everyOpenLoop: (notes) => notes.everyOpenLoop,
  openLoopsAmong: (notes, { older }) => notes.openLoopsAmong([older]),
  byIds: (notes, { older }) => notes.byIds([older]),
  capturedFrom: (notes) => notes.capturedFrom(oldNoteEventId),
  changedAfter: (notes) =>
    notes.changedAfter({
      trustLevel: "owner",
      after: undefined,
      through: undefined,
      limit: 20,
    }),
  similarTo: (notes, { friend }) =>
    notes
      .byIds([friend])
      .pipe(
        Effect.flatMap(([note]) =>
          note === undefined
            ? Effect.die("The Note is not found")
            : notes.similarTo(note, 20)
        )
      ),
  texts: (notes) => notes.texts,
  list: (notes) => notes.list,
  all: (notes) => notes.all,
};

const composedReaders: Readonly<Record<string, Read>> = {
  "the linked Notes of a found Note": (notes) =>
    notes.search({ query: "Gdynia", limit: 5 }),
  "the links that an edit returns": (notes, { friend }) =>
    notes.update({
      noteId: friend,
      eventId: "edit",
      text: "Ana lives in Sopot",
      savingRun: { ownerWords: undefined, markedUntrusted: false },
    }),
  "the Summary open items": () => openItemsOf(defaultBehaviorConfig),
  "the Notes of a Script": (notes) =>
    Effect.gen(function* scriptNotesEffect() {
      return yield* freezeSources(
        {
          notes,
          routines: yield* Routines,
          files: yield* Files,
          journal: yield* Journal,
          schedules: yield* Schedules,
        },
        {
          sources: { notes: true },
          days: {
            today: "2026-12-13",
            timeZone: DateTime.zoneMakeOffset(0),
          },
          maxRows: 100,
        }
      );
    }),
  "the Note labels of the gate": (notes) => noteRecordsOf(notes),
};

const readers = Object.entries({ ...storeReaders, ...composedReaders });

const seedReplacedWithOpenLoop = async (userId: number) => {
  const ownerId = await addOwner(userId);
  const friend = await keep(ownerId, friendText);
  const older = await keep(ownerId, oldText, {
    linkedNoteIds: [friend],
    openLoopKind: "errand",
  });
  const newer = await keep(ownerId, newText);
  return { ownerId, friend, older, newer };
};

const scheduleRow = (id: string, noteId: string) =>
  `INSERT INTO schedules (schedule_id, owner_id, action, set_by, text, prompt_origin, note_id, next_due_at, state, source_event_id, request_key, created_at, changed_at) VALUES ('${id}', 'owner', 'send_text', 'owner', 'x', 'code', ${noteId}, '2099-12-10T09:00:00.000Z', 'active', 'turn', '${id}', '2026-12-01T10:00:00.000Z', '2026-12-01T10:00:00.000Z')`;

const forget = async (
  userId: number,
  ownerId: string,
  noteIds: readonly string[]
) => {
  const sentBefore = fakeTelegram.sent.length;
  scriptModel([
    {
      callTool: forgetPreviewToolName,
      input: { noteIds, profileEntryIds: [] },
    },
    { say: "Tap Approve to delete it." },
  ]);
  await telegramWebhook(
    textUpdate({ fromUserId: userId, text: "Forget the parcel code" })
  );
  await expect
    .poll(() => fakeTelegram.sent.length, { timeout: 10_000 })
    .toBe(sentBefore + 2);
  const [approval] = await rowsOf<{
    pending_approval_id: string;
    channel_message_id: string;
    owner_summary: string;
  }>(
    ownerId,
    "SELECT * FROM pending_approvals WHERE kind = 'forget_plan' AND channel_message_id IS NOT NULL"
  );
  await tapApprove(userId, {
    pendingApprovalId: approval?.pending_approval_id ?? "",
    messageId: Number(approval?.channel_message_id),
  });
  await expect
    .poll(
      () =>
        rowsOf(
          ownerId,
          "SELECT 1 FROM journal_entries WHERE kind = 'Forgotten'"
        ),
      { timeout: 10_000 }
    )
    .toHaveLength(1);
  return approval?.owner_summary ?? "";
};

const storedNoteIds = async (ownerId: string) => {
  const rows = await rowsOf<{ note_id: string }>(
    ownerId,
    "SELECT note_id FROM notes"
  );
  return rows.map(({ note_id }) => note_id);
};

const storedTextOf = async (ownerId: string) => {
  const texts = await everyStoreText(ownerId);
  return texts.join("\n");
};

const noteRow = (noteId: string, text: string) =>
  sql`INSERT INTO notes (note_id, owner_id, text, source_event_id, source_channel, source_conversation_id, source_channel_message_id, trust_level, text_hash, captured_at, last_checked_at) VALUES (${noteId}, 'owner', ${text}, ${noteId}, 'telegram', '1', '1', 'owner', ${noteId}, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`;

beforeEach(() => {
  resetFakes();
});

describe("the readers of Notes", () => {
  it.each(readers.map(([name, read], index) => ({ name, read, index })))(
    "$name returns a Note, and not after it is replaced",
    async ({ read, index }) => {
      const { ownerId, friend, older, newer } = await seedReplacedWithOpenLoop(
        954_100 + index
      );
      const readNow = async () =>
        JSON.stringify(
          await inAgent(
            ownerId,
            Notes.pipe(
              Effect.flatMap((notes) => read(notes, { friend, older }))
            )
          )
        );
      const before = await readNow();
      await execute(ownerId, [
        `UPDATE notes SET replaced_by_note_id = '${newer}' WHERE note_id = '${older}'`,
        `UPDATE notes SET text = '${friendText}' WHERE note_id = '${friend}'`,
      ]);
      const after = await readNow();

      expect(before).toContain(older);
      expect(after).not.toContain(older);
      expect(after).not.toContain(oldText);
    }
  );

  it("finds a Note that ranks below Replaced Notes, and counts only Notes that it can show", async () => {
    const { ownerId, friend, older, newer } = await seedPair(954_001);
    await replace(ownerId, older, newer);

    expect(await searched(ownerId, "Parcel code Ana", 1)).toEqual([newText]);
    expect(await searched(ownerId, "1111")).toEqual([]);
    const linked = await withNotes(ownerId, (notes) =>
      notes.listLinked(friend, 0)
    );
    expect(linked.linkedNotes.map(({ noteId }) => noteId)).toEqual([newer]);
    expect(linked.linkedNoteCount).toBe(1);
  });

  it("refuses an edit and a new link that name a Replaced Note", async () => {
    const { ownerId, older, newer } = await seedPair(954_002);
    await replace(ownerId, older, newer);
    const edit = (noteId: string, linkedNoteIds: readonly string[]) =>
      withNotes(ownerId, (notes) =>
        notes
          .update({
            noteId,
            linkedNoteIds,
            text: "x",
            eventId: "edit",
            savingRun: { ownerWords: undefined, markedUntrusted: false },
          })
          .pipe(
            Effect.match({ onFailure: () => "refused", onSuccess: () => "ran" })
          )
      );

    expect(await edit(older, [])).toBe("refused");
    expect(await edit(newer, [older])).toBe("refused");
  });
});

describe("a replace", () => {
  it("gives the links to the replacing Note, changes no text, writes a Journal Entry, and its undo puts back exactly the earlier state", async () => {
    const { ownerId, friend, older, newer } = await seedPair(954_010);
    const shared = await keep(ownerId, "Shared", {
      linkedNoteIds: [older, newer],
    });
    const before = await notesAndLinksOf(ownerId);

    const replacement = await replacementOf(ownerId, older, newer);

    const after = await notesAndLinksOf(ownerId);
    expect(after.notes).toEqual(
      before.notes.map((note) =>
        note["note_id"] === older
          ? { ...note, replaced_by_note_id: newer }
          : note
      )
    );
    expect(replacement.addedLinks.map(({ noteId }) => noteId)).toEqual([
      friend,
    ]);
    const linked = await withNotes(ownerId, (notes) =>
      notes.listLinked(newer, 0)
    );
    expect(new Set(linked.linkedNotes.map(({ noteId }) => noteId))).toEqual(
      new Set([friend, shared])
    );
    expect(
      await rowsOf(
        ownerId,
        "SELECT event_id, json_extract(record, '$.noteId') AS note_id, json_extract(record, '$.replacedByNoteId') AS by_id FROM journal_entries WHERE kind = 'NoteReplaced'"
      )
    ).toEqual([{ event_id: "night", note_id: older, by_id: newer }]);

    expect(await recall(ownerId, replacement)).toBe(true);
    expect(await notesAndLinksOf(ownerId)).toEqual(before);
    expect(await recall(ownerId, replacement)).toBe(false);
  });

  it("refuses the same Note, an open Open Loop, an active Schedule, a Replaced Note, and a loop, and writes nothing", async () => {
    const { ownerId, friend, older, newer } = await seedPair(954_011);
    const open = await keep(ownerId, "Pay Ana", { openLoopKind: "errand" });
    const reminded = await keep(ownerId, "Call Ben");
    const followed = await keep(ownerId, "Ask Cleo");
    await execute(ownerId, [
      scheduleRow("s1", `'${reminded}'`),
      scheduleRow("s2", "NULL"),
      `INSERT INTO schedule_open_loops (schedule_id, note_id) VALUES ('s2', '${followed}')`,
    ]);
    await replace(ownerId, older, newer);
    const before = await notesAndLinksOf(ownerId);
    const pairs = [
      [newer, newer],
      [open, newer],
      [reminded, newer],
      [followed, newer],
      [older, friend],
      [newer, older],
    ] as const;

    const results = await withNotes(ownerId, (notes) =>
      Effect.forEach(pairs, ([noteId, replacedByNoteId]) =>
        notes.replace({ noteId, replacedByNoteId, eventId: "night" })
      )
    );
    const reasons = results.map((result) =>
      result._tag === "Refused" ? result.reason : "replaced"
    );

    expect(reasons).toEqual([
      "same_note",
      "open_open_loop",
      "active_schedule",
      "active_schedule",
      "already_replaced",
      "replacing_note_is_replaced",
    ]);
    expect(await notesAndLinksOf(ownerId)).toEqual(before);
  });

  it("refuses the undo after an edit of the replacing Note, after a later replace of it, and after a new copy of an added link", async () => {
    const edited = await seedPair(954_012);
    const editedReplacement = await replacementOf(
      edited.ownerId,
      edited.older,
      edited.newer
    );
    await withNotes(edited.ownerId, (notes) =>
      notes.update({
        noteId: edited.newer,
        eventId: "edit",
        text: "Parcel code is 3333",
        savingRun: { ownerWords: undefined, markedUntrusted: false },
      })
    );
    const chained = await seedPair(954_013);
    const first = await replacementOf(
      chained.ownerId,
      chained.older,
      chained.newer
    );
    const newest = await keep(chained.ownerId, "Parcel code is 4444");
    const second = await replacementOf(chained.ownerId, chained.newer, newest);
    const relinked = await seedPair(954_014);
    const relinkedReplacement = await replacementOf(
      relinked.ownerId,
      relinked.older,
      relinked.newer
    );
    await execute(relinked.ownerId, [
      `UPDATE note_links SET created_at = '2099-01-01T00:00:00.000Z' WHERE '${relinked.newer}' IN (from_note_id, to_note_id)`,
    ]);

    expect(await recall(edited.ownerId, editedReplacement)).toBe(false);
    expect(await recall(relinked.ownerId, relinkedReplacement)).toBe(false);
    expect(await recall(chained.ownerId, first)).toBe(false);
    expect(await recall(chained.ownerId, second)).toBe(true);
    expect(await recall(chained.ownerId, first)).toBe(true);
  });

  it("refuses the undo of the capture and of an earlier edit of both Notes while the replace stands", async () => {
    const { ownerId, older, newer } = await seedPair(954_015);
    const undosOf = (noteId: string, text: string) =>
      withNotes(ownerId, (notes) =>
        Effect.gen(function* undosEffect() {
          const { edit } = yield* notes.update({
            noteId,
            eventId: "edit",
            text,
            savingRun: { ownerWords: undefined, markedUntrusted: false },
          });
          const [note] = yield* notes.byIds([noteId]);
          if (edit === undefined || note === undefined) {
            return yield* Effect.die("The edit changed nothing");
          }
          return { edit, capture: yield* notes.captureStateOf(note) };
        })
      );
    const undos = [
      await undosOf(older, "Old A"),
      await undosOf(newer, "New B"),
    ];
    const validity = () =>
      withNotes(ownerId, (notes) =>
        Effect.all(
          undos.flatMap(({ edit, capture }) => [
            notes.isUnchangedSinceEdit(edit),
            notes.isUnchangedSinceCapture(capture),
          ])
        )
      );

    expect(await validity()).toEqual([true, true, true, true]);
    const replacement = await replacementOf(ownerId, older, newer);
    expect(await validity()).toEqual([false, false, false, false]);
    await recall(ownerId, replacement);
    expect(await validity()).toEqual([true, true, true, true]);
  });

  it("refuses to open the closed Open Loop of a Replaced Note again", async () => {
    const ownerId = await addOwner(954_016);
    const older = await keep(ownerId, oldText, { openLoopKind: "errand" });
    const newer = await keep(ownerId, newText);
    const { note } = await withNotes(ownerId, (notes) =>
      notes.closeOpenLoop({ noteId: older, eventId: "close", reason: "done" })
    );
    const canReopen = () =>
      withNotes(ownerId, (notes) =>
        notes.isUnchangedSinceClose({
          noteId: older,
          closed: { _tag: "Closed", kind: "errand", reason: "done" },
          closedCheckedAt: note.lastCheckedAt,
        })
      );

    expect(await canReopen()).toBe(true);
    await replace(ownerId, older, newer);
    expect(await canReopen()).toBe(false);
  });
});

describe("a Forget of Notes that were replaced", () => {
  it("takes the whole chain that a picked Note replaced, and the preview names it", async () => {
    const { ownerId, friend, older, newer } = await seedPair(954_020);
    const newest = await keep(ownerId, "Parcel code is 5555");
    await replace(ownerId, older, newer);
    await replace(ownerId, newer, newest);

    const preview = await forget(954_020, ownerId, [newest]);

    expect(preview).toContain('- 1 Note: "Parcel code is 5555"');
    expect(preview).toContain(
      `- 2 older Notes that it replaced: "${oldText}", "${newText}".`
    );
    expect(await storedNoteIds(ownerId)).toEqual([friend]);
    const stored = await storedTextOf(ownerId);
    for (const forgotten of [older, newer, newest, oldText, newText]) {
      expect(stored).not.toContain(forgotten);
    }
  }, 30_000);

  it("leaves the Note that replaced the picked Note, with its links", async () => {
    const { ownerId, friend, older, newer } = await seedPair(954_021);
    await replace(ownerId, older, newer);

    const preview = await forget(954_021, ownerId, [older]);

    expect(preview).toContain(`- 1 Note: "${oldText}"`);
    expect(preview).not.toContain(newText);
    expect(new Set(await storedNoteIds(ownerId))).toEqual(
      new Set([friend, newer])
    );
    const linked = await withNotes(ownerId, (notes) =>
      notes.listLinked(newer, 0)
    );
    expect(linked.linkedNotes.map(({ noteId }) => noteId)).toEqual([friend]);
    expect(await storedTextOf(ownerId)).not.toContain(older);
  }, 30_000);

  it("is never refused for one Note that replaced more than 50 Notes in more than 200 Turns", async () => {
    const ownerId = await addOwner(954_022);
    const newest = await keep(ownerId, "Parcel code is 6666");
    await Promise.all(
      Array.from({ length: 60 }, (_, index) =>
        keepNote(ownerId, `Old ${index}`, `old-${index}`)
      )
    );
    await execute(ownerId, [
      `UPDATE notes SET replaced_by_note_id = '${newest}' WHERE text LIKE 'Old %'`,
      ...Array.from({ length: 201 }, (_, index) =>
        conversationRow(`reader-${index}`, `read ${newest}`)
      ),
    ]);

    await forget(954_022, ownerId, [newest]);

    expect(await storedNoteIds(ownerId)).toEqual([]);
  }, 60_000);
});

describe("the migration that adds the reference", () => {
  it("keeps the Notes, their links, the search index, and the triggers of the Notes", async () => {
    const migration = "20261213113253_replaced_notes";
    const migrationsBefore = Object.fromEntries(
      Object.entries(personalAgentMigrations.migrations).filter(
        ([name]) => name < migration
      )
    );
    const agent = await personalAgentFor(
      env.PERSONAL_AGENT,
      OwnerIdSchema.make("replaced-notes-migration")
    );

    await runInDurableObject(agent, async (_instance, { storage }) => {
      const read = (query: string) => storage.sql.exec(query).toArray();
      const triggerNames = () =>
        read(
          "SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'notes' ORDER BY name"
        ).map(({ name }) => name);
      await Effect.runPromise(
        AgentStorage.pipe(
          Effect.flatMap(({ database }) =>
            Effect.gen(function* seedEffect() {
              yield* database.run(noteRow("a", "red scarf"));
              yield* database.run(noteRow("b", "blue scarf"));
              yield* database.run(
                sql`INSERT INTO note_links (from_note_id, to_note_id, created_at) VALUES ('a', 'b', '2026-01-01T00:00:00.000Z')`
              );
            })
          ),
          Effect.provide(
            AgentStorage.layer(storage, { migrations: migrationsBefore }).pipe(
              Layer.orDie
            )
          )
        )
      );
      const notesBefore = read("SELECT * FROM notes ORDER BY note_id");
      const linksBefore = read("SELECT * FROM note_links");
      const triggersBefore = triggerNames();

      await Effect.runPromise(
        AgentStorage.pipe(
          Effect.asVoid,
          Effect.provide(AgentStorage.layer(storage).pipe(Layer.orDie))
        )
      );

      expect(read("SELECT * FROM notes ORDER BY note_id")).toEqual(
        notesBefore.map((note) => ({ ...note, replaced_by_note_id: null }))
      );
      expect(read("SELECT * FROM note_links")).toEqual(linksBefore);
      expect(triggersBefore).toContain("notes_fts_update");
      expect(triggerNames()).toEqual(
        [...triggersBefore, "trigger_wake_note_replaced"].toSorted()
      );
      storage.sql.exec(
        "UPDATE notes SET text = 'green hat' WHERE note_id = 'a'"
      );
      expect(
        read("SELECT note_id FROM notes_fts WHERE notes_fts MATCH 'green'")
      ).toEqual([{ note_id: "a" }]);
    });
  });
});

describe("the undo tool", () => {
  useFakeClock();

  it("brings a Replaced Note back, and a Turn runs while an earlier edit of the Replaced Note is in the undo list", async () => {
    const userId = 954_030;
    fakeUntappedTools.add(undoReceiptItemToolName);
    const ownerId = await ownerInWarsaw(userId);
    const older = await keep(ownerId, oldText);
    const newer = await keep(ownerId, newText);
    const say = async (text: string) => {
      await telegramWebhook(textUpdate({ fromUserId: userId, text }));
      await advanceUntil(async () =>
        expect(
          await rowsOf(
            ownerId,
            "SELECT event_id FROM inbox_events WHERE state = 'pending'"
          )
        ).toEqual([])
      );
    };
    scriptModel([
      {
        callTool: updateNoteToolName,
        input: { noteId: older, text: "Parcel code is 1112" },
      },
      { say: "Changed." },
    ]);
    await say("the parcel code is 1112");
    const replacement = await replacementOf(ownerId, older, newer);
    await inAgent(
      ownerId,
      Effect.gen(function* recordEffect() {
        const undos = yield* ChangeUndos;
        const { database } = yield* AgentStorage;
        yield* undos.record({
          eventId: "night",
          toolCallId: "replace-1",
          inverse: { _tag: "RestoreReplacedNote", ...replacement },
        });
        yield* listReceiptCalls(database, "night", [
          { callId: "replace-1", ownerLine: "Note replaced" },
        ]);
      })
    );
    scriptModel([
      { callTool: undoReceiptItemToolName, input: { itemId: "u2" } },
      { say: "Ok." },
    ]);

    await say("bring the old one back");

    const prompt = JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt);
    expect(prompt).toContain("u2: Note replaced");
    expect(fakeTelegram.sent.at(-1)?.body.text).toBe(
      'Ok.\n\nUndone: Note put back: "Parcel code is 1112"'
    );
    expect(
      await rowsOf(
        ownerId,
        "SELECT 1 FROM notes WHERE replaced_by_note_id IS NOT NULL"
      )
    ).toEqual([]);
  }, 60_000);
});
