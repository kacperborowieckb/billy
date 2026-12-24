import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";

import { noValueKeptProblem } from "../src/billy-page/page-drawing-of.ts";
import {
  distanceSource,
  lastValuesOf,
  logRun,
  makePageCard,
  notesSource,
  noteTexts,
  openPage,
  ownerWithRuns,
  pageInput,
  pageName,
} from "./billy-page-flow.ts";
import { resetFakes } from "./fakes.ts";
import { everyStoreText, keepNote, noteIdOf } from "./forget-test-agent.ts";
import { countOf, sqlIn } from "./routine-flow.ts";
import { sentTexts } from "./trigger-flow.ts";
import { approveForget, askToForget } from "./trigger-forget-flow.ts";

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
});
