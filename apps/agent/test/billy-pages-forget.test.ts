import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";

import { billyPagesToolName } from "../src/billy-page/billy-page-values.ts";
import { noValueKeptProblem } from "../src/billy-page/page-drawing-of.ts";
import { routinesToolName } from "../src/routine/routine-tool-names.ts";
import {
  cardsShown,
  distanceSource,
  lastValuesOf,
  logRun,
  makePageCard,
  notesSource,
  noteTexts,
  openPage,
  ownerWithRuns,
  pageCards,
  pageInput,
  pageName,
} from "./billy-page-flow.ts";
import { fakeTelegram, resetFakes, scriptModel } from "./fakes.ts";
import { everyStoreText, keepNote, noteIdOf } from "./forget-test-agent.ts";
import { say } from "./mcp-approval-flow.ts";
import { countOf, sqlIn } from "./routine-flow.ts";
import { sentTexts } from "./trigger-flow.ts";
import { approveForget, askToForget } from "./trigger-forget-flow.ts";

const forgottenDistance =
  /(?<!\d|\d:)(?:7\.77|15\.77)|(?<![\w-])(?:7770|15770)(?![\w-])|Kabaty/u;

const multiTurnTimeout = { timeout: 30_000 };

const pageTables = [
  "billy_pages",
  "billy_page_versions",
  "billy_page_values",
  "billy_page_files",
  "files",
];

const pageRowsOf = async (ownerId: string) =>
  Object.fromEntries(
    await Promise.all(
      pageTables.map(async (table) => [table, await countOf(ownerId, table)])
    )
  );

const objectCountOf = async (ownerId: string) => {
  const { objects } = await env.FILES.list({
    prefix: `owners/${ownerId}/files/`,
  });
  return objects.length;
};

const notesLayout =
  '<h1>Notes</h1><ul><li data-each="text in notes.texts">{{text}}</li></ul>';

const trackerIdOf = async (ownerId: string) => {
  const [tracker] = await sqlIn<{ tracker_id: string }>(
    ownerId,
    "SELECT tracker_id FROM trackers"
  );
  return tracker?.tracker_id ?? "";
};

const logsSource = (trackerId: string) => ({
  kind: "script",
  name: "logs",
  label: "Each run",
  sources: { trackerIds: [trackerId] },
  script: `async function run(api) { const entries = await api.entries(${JSON.stringify(trackerId)}); return { values: { distances: entries.map(({ values }) => values.distance) } }; }`,
});

const forgottenFileId = "file-run";

const newestLogFromAFile = async (ownerId: string) => {
  const [entry] = await sqlIn<{ entry_id: string }>(
    ownerId,
    "SELECT entry_id FROM tracker_entries ORDER BY rowid DESC LIMIT 1"
  );
  const entryId = entry?.entry_id ?? "";
  await sqlIn(
    ownerId,
    "INSERT INTO files (file_id, owner_id, kind, media_type, byte_size, name, source_event_id, channel, origin, trust_level, version, extract_state, extract, created_at) VALUES (?, ?, 'photo', 'image/jpeg', 100, 'watch.jpg', 'event-file-run', 'telegram', 'owner_sent', 'owner', 1, 'done', 'A run', '2026-12-01T10:00:00.000Z')",
    forgottenFileId,
    ownerId
  );
  await sqlIn(
    ownerId,
    "INSERT INTO file_record_copies (file_id, record_id) VALUES (?, ?)",
    forgottenFileId,
    entryId
  );
  return entryId;
};

const pageRowsHolding = async (ownerId: string, text: string) => {
  const stored = await everyStoreText(ownerId);
  return stored.filter(
    (row) => row.startsWith("billy_page") && row.includes(text)
  );
};

beforeEach(() => {
  resetFakes();
});

describe("Forget and pages", multiTurnTimeout, () => {
  it("names the page of a forgotten Routine and deletes its versions, values, and picture", async () => {
    const { userId, ownerId, runId } = await ownerWithRuns(1_165_201);
    await logRun(userId, runId, "8 km");
    const pageId = await makePageCard(
      userId,
      pageInput([distanceSource(runId)])
    );
    await openPage(userId, pageId);
    expect(await objectCountOf(ownerId)).toBe(1);

    const card = await askToForget(userId, ownerId, { routineIds: [runId] });
    expect(card.owner_summary).toContain(`1 page that came from them`);
    expect(card.owner_summary).toContain(pageName);
    await approveForget(userId, card);

    expect(sentTexts().at(-1)).toContain("I deleted 1 page");
    expect(await pageRowsOf(ownerId)).toEqual(
      Object.fromEntries(pageTables.map((table) => [table, 0]))
    );
    expect(await objectCountOf(ownerId)).toBe(0);
    expect(await lastValuesOf(userId, pageId)).toEqual({
      refusal: "no_such_page",
    });
  });

  it("deletes the kept value that held a forgotten Note and keeps the page of other records", async () => {
    const { userId, ownerId } = await ownerWithRuns(1_165_202);
    const secret = "Ana prefers falcons";
    await keepNote(ownerId, secret, "note-secret");
    await keepNote(ownerId, "Buy gels", "note-kept");
    const pageId = await makePageCard(
      userId,
      pageInput([notesSource(noteTexts)], notesLayout)
    );

    const card = await askToForget(userId, ownerId, {
      noteIds: [await noteIdOf(ownerId, secret)],
    });
    expect(card.owner_summary).toContain(`1 page saved from them`);
    expect(card.owner_summary).toContain(pageName);
    await approveForget(userId, card);

    const stored = await everyStoreText(ownerId);
    expect(stored.filter((row) => row.includes(secret))).toEqual([]);
    expect(await objectCountOf(ownerId)).toBe(0);
    const { last, current } = await openPage(userId, pageId);
    expect(last["notes"]).toEqual({
      label: "Your Notes",
      data: null,
      readAt: "",
      problem: noValueKeptProblem,
    });
    expect(current["notes"]?.data).toEqual({ texts: ["Buy gels"] });
  });

  it("deletes the version that names a forgotten record in its layout and falls back to the version before it", async () => {
    const { userId, ownerId, runId } = await ownerWithRuns(1_165_203);
    await keepNote(ownerId, "Old plan", "note-plan");
    const noteId = await noteIdOf(ownerId, "Old plan");
    const pageId = await makePageCard(
      userId,
      pageInput([distanceSource(runId)])
    );
    await sqlIn(
      ownerId,
      "INSERT INTO billy_page_versions (page_id, version, name, locale, layout, sources, trust_level, read_untrusted_file_text, source_event_id, created_at) SELECT page_id, 2, 'Plan', locale, ?, sources, trust_level, read_untrusted_file_text, 'later-turn', created_at FROM billy_page_versions",
      `<h1 data-note="${noteId}">Plan</h1>`
    );
    await sqlIn(ownerId, "UPDATE billy_pages SET version = 2");

    const card = await askToForget(userId, ownerId, { noteIds: [noteId] });
    expect(card.owner_summary).toContain("Plan");
    await approveForget(userId, card);

    expect(await lastValuesOf(userId, pageId)).toMatchObject({
      version: 1,
      drawing: { name: pageName },
    });
  });

  it("leaves one forgotten log in no page, version, or last value, and keeps the other logs", async () => {
    const { userId, ownerId, runId } = await ownerWithRuns(1_168_201);
    await logRun(userId, runId, "8 km");
    const pageId = await makePageCard(
      userId,
      pageInput([distanceSource(runId), logsSource(await trackerIdOf(ownerId))])
    );
    scriptModel([
      {
        callTool: routinesToolName,
        input: {
          op: "log",
          entries: [
            {
              routineId: runId,
              values: { distance: "7.77 km" },
            },
          ],
        },
      },
      {
        callTool: billyPagesToolName,
        input: {
          ...pageInput([distanceSource(runId)]),
          name: "Kabaty forest",
        },
      },
      { say: "I logged it and made the page." },
    ]);
    const cards = pageCards().length;
    await say(
      userId,
      "I ran 7.77 km in Kabaty forest, log it and show it on a page",
      fakeTelegram.sent.length
    );
    await cardsShown(cards + 1);
    await openPage(userId, pageId);
    const entryId = await newestLogFromAFile(ownerId);
    expect(await pageRowsHolding(ownerId, entryId)).not.toEqual([]);

    const card = await askToForget(userId, ownerId, {
      fileIds: [forgottenFileId],
    });
    await approveForget(userId, card);

    expect(await pageRowsHolding(ownerId, entryId)).toEqual([]);
    const stored = await everyStoreText(ownerId);
    expect(stored.filter((row) => forgottenDistance.test(row))).toEqual([]);
    expect(await countOf(ownerId, "billy_pages")).toBe(1);
    const { last, current } = await openPage(userId, pageId);
    for (const name of ["runs", "logs"]) {
      expect(last[name]).toMatchObject({
        data: null,
        problem: noValueKeptProblem,
      });
    }
    expect(current["runs"]).toMatchObject({ data: { result: { value: 8 } } });
    expect(current["logs"]).toMatchObject({ data: { distances: [8] } });
  });
});
