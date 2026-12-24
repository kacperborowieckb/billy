import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { messageBackgroundJobToolName } from "../src/background-job/message-background-job-tool-name.ts";
import { noValueKeptProblem } from "../src/billy-page/page-drawing-of.ts";
import { captureNoteToolName } from "../src/notes/capture-note-tool.ts";
import { searchNotesToolName } from "../src/notes/search-notes-tool.ts";
import { cardsShown, lastValuesOf } from "./billy-page-flow.ts";
import {
  givesNewResult,
  madePage,
  makesResearchPage,
  newFlats,
  pageOfJob,
  picturePageSteps,
  searches,
  startsJob,
  tapUpdate,
} from "./billy-page-research-flow.ts";
import {
  jobTurnCalls,
  resetJobModel,
  scriptJobModel,
} from "./fake-job-model.ts";
import type { ScriptedJobStep } from "./fake-job-model.ts";
import { fakeTelegram, resetFakes, scriptModel } from "./fakes.ts";
import { everyStoreText, keepNote, noteIdOf } from "./forget-test-agent.ts";
import { finishJob, keepWorking, waitFor } from "./job-start-flow.ts";
import { say } from "./mcp-approval-flow.ts";
import { countOf, ownerInWarsaw, sqlIn } from "./routine-flow.ts";
import { approveForget, askToForget } from "./trigger-forget-flow.ts";

const multiTurnTimeout = { timeout: 60_000 };

const wish = "Ana wants a balcony";

const flatsForAna = {
  flats: [{ name: "Flat with a balcony for Ana", price: 3000 }],
};

const readsNotes: ScriptedJobStep = {
  callTool: searchNotesToolName,
  input: { query: "balcony" },
};

const ownerWithWish = async (userId: number) => {
  const ownerId = await ownerInWarsaw(userId);
  await keepNote(ownerId, wish, "note-wish");
  return { userId, ownerId, noteId: await noteIdOf(ownerId, wish) };
};

const forgets = async (
  userId: number,
  ownerId: string,
  picked: Record<string, unknown>
) => {
  const card = await askToForget(userId, ownerId, picked);
  await approveForget(userId, card);
};

const rowsHolding = async (ownerId: string, text: string) => {
  const stored = await everyStoreText(ownerId);
  return stored.filter((row) => row.includes(text));
};

const versionsHolding = async (ownerId: string, text: string) => {
  const rows = await rowsHolding(ownerId, text);
  return rows.filter((row) => row.startsWith("billy_page_versions"));
};

const objectCountOf = async (ownerId: string) => {
  const { objects } = await env.FILES.list({
    prefix: `owners/${ownerId}/files/`,
  });
  return objects.length;
};

beforeEach(() => {
  resetFakes();
  resetJobModel();
});

afterEach(resetJobModel);

describe("Forget and a page from research", multiTurnTimeout, () => {
  it("deletes the page of a job that read a forgotten Note", async () => {
    const { userId, ownerId, noteId } = await ownerWithWish(1_169_201);
    const pageId = await pageOfJob(userId, [
      readsNotes,
      makesResearchPage(flatsForAna),
      finishJob(madePage),
    ]);

    await forgets(userId, ownerId, { noteIds: [noteId] });

    expect(await rowsHolding(ownerId, "balcony")).toEqual([]);
    expect(await countOf(ownerId, "billy_pages")).toBe(0);
    expect(await objectCountOf(ownerId)).toBe(0);
    expect(await lastValuesOf(userId, pageId)).toEqual({
      refusal: "no_such_page",
    });
  });

  it("deletes the page whose request holds a steering message of a forgotten Note", async () => {
    const userId = 1_169_204;
    const ownerId = await ownerInWarsaw(userId);
    const { promise, resolve } = Promise.withResolvers<undefined>();
    await startsJob(userId, [
      { waitsFor: promise },
      keepWorking("The Owner has one more wish."),
      searches,
      makesResearchPage(),
      finishJob(madePage),
    ]);
    await waitFor(() => expect(jobTurnCalls()).toHaveLength(1));
    scriptModel([
      {
        callTool: captureNoteToolName,
        input: { text: wish },
      },
      { callTool: messageBackgroundJobToolName, input: {} },
      { say: "The job knows it." },
    ]);
    await say(
      userId,
      "Only flats with a balcony, keep that",
      fakeTelegram.sent.length
    );
    resolve(undefined);
    await cardsShown(1);
    expect(await versionsHolding(ownerId, "balcony")).toHaveLength(1);

    await forgets(userId, ownerId, {
      noteIds: [await noteIdOf(ownerId, wish)],
    });

    expect(await rowsHolding(ownerId, "balcony")).toEqual([]);
    expect(await countOf(ownerId, "billy_pages")).toBe(0);
  });

  it("deletes only the result when the job of the last Update read the forgotten Note, and the page can be updated again", async () => {
    const { userId, ownerId, noteId } = await ownerWithWish(1_169_202);
    const pageId = await pageOfJob(userId);
    scriptJobModel([
      readsNotes,
      givesNewResult(flatsForAna),
      finishJob("There is a flat with a balcony."),
    ]);
    await tapUpdate(userId, pageId);
    await cardsShown(2);

    await forgets(userId, ownerId, { noteIds: [noteId] });

    expect(await rowsHolding(ownerId, "balcony")).toEqual([]);
    const emptied = await lastValuesOf(userId, pageId);
    expect(emptied.drawing.sources["found"]).toMatchObject({
      data: null,
      problem: noValueKeptProblem,
    });

    scriptJobModel([
      searches,
      givesNewResult(),
      finishJob("The flats are new."),
    ]);
    expect(await tapUpdate(userId, pageId)).toEqual({ status: "running" });
    await cardsShown(3);
    const updated = await lastValuesOf(userId, pageId);
    expect(updated.drawing.sources["found"]?.data).toEqual(newFlats);
  });

  it("leaves a forgotten picture of the job on no page", async () => {
    const userId = 1_169_203;
    const ownerId = await ownerInWarsaw(userId);
    await pageOfJob(userId, picturePageSteps());
    const [picture] = await sqlIn<{ file_id: string }>(
      ownerId,
      "SELECT file_id FROM files WHERE source_event_id LIKE '%:browser:%'"
    );
    const fileId = picture?.file_id ?? "none";
    expect(await rowsHolding(ownerId, fileId)).not.toEqual([]);

    await forgets(userId, ownerId, { fileIds: [fileId] });

    expect(await rowsHolding(ownerId, fileId)).toEqual([]);
    expect(await objectCountOf(ownerId)).toBe(0);
  });
});
