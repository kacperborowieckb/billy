import { pageCopyForms } from "@repo/contracts/billy-page";
import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { backgroundJobsToolName } from "../src/background-job/background-jobs-tool-names.ts";
import { noValueKeptProblem } from "../src/billy-page/page-drawing-of.ts";
import { notesToolName } from "../src/notes/notes-tool-names.ts";
import { copiesOf } from "./billy-page-copies-flow.ts";
import {
  cardsShown,
  lastValuesOf,
  shareInTelegram,
} from "./billy-page-flow.ts";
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
import { resetJobModel, scriptJobModel } from "./fake-job-model.ts";
import type { ScriptedJobStep } from "./fake-job-model.ts";
import { fakeTelegram, resetFakes, scriptModel } from "./fakes.ts";
import { everyStoreText, keepNote, noteIdOf } from "./forget-test-agent.ts";
import { finishJob, jobsOf, keepWorking, waitFor } from "./job-start-flow.ts";
import { say } from "./mcp-approval-flow.ts";
import { countOf, ownerInWarsaw, sqlIn } from "./routine-flow.ts";
import { approveForget, askToForget } from "./trigger-forget-flow.ts";
import { jobMessagesSent, turnsEnd } from "./turns-end.ts";

const multiTurnTimeout = { timeout: 60_000 };

const wish = "Ana wants a balcony";

const flatsForAna = {
  flats: [{ name: "Flat with a balcony for Ana", price: 3000 }],
};

const readsNotes: ScriptedJobStep = {
  callTool: notesToolName,
  input: { op: "search", query: "balcony" },
};

const ownerWithWish = async (userId: number) => {
  const ownerId = await ownerInWarsaw(userId);
  await keepNote(ownerId, wish, "note-wish");
  return { userId, ownerId, noteId: await noteIdOf(ownerId, wish) };
};

const steersWithWish = async (userId: number, ownerId: string) => {
  await waitFor(async () => {
    const jobs = await jobsOf(ownerId);
    expect(jobs.at(-1)?.status).toBe("running");
  });
  scriptModel([
    { callTool: notesToolName, input: { op: "add", text: wish } },
    {
      callTool: backgroundJobsToolName,
      input: { op: "message", withMessageBefore: false },
    },
    { say: "The job knows it." },
  ]);
  await say(
    userId,
    "Only flats with a balcony, keep that",
    fakeTelegram.sent.length
  );
};

const forgets = async (
  userId: number,
  ownerId: string,
  picked: Record<string, unknown>
) => {
  await turnsEnd(ownerId);
  await jobMessagesSent(ownerId);
  const card = await askToForget(userId, ownerId, picked);
  await approveForget(userId, card);
};

const rowsHolding = async (ownerId: string, text: string) => {
  const stored = await everyStoreText(ownerId);
  return stored.filter((row) => row.includes(text));
};

const pageRowsHolding = async (ownerId: string, text: string) => {
  const rows = await rowsHolding(ownerId, text);
  return rows.filter((row) => row.startsWith("billy_page"));
};

const sharesEachForm = async (userId: number, pageId: string) => {
  const shown = await lastValuesOf(userId, pageId);
  for (const form of pageCopyForms) {
    // oxlint-disable-next-line no-await-in-loop
    expect(await shareInTelegram(userId, shown, form)).toEqual({
      _tag: "SentToChat",
    });
  }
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
  it("deletes the page of a job that read a forgotten Note, and its copies", async () => {
    const { userId, ownerId, noteId } = await ownerWithWish(1_169_201);
    const pageId = await pageOfJob(userId, [
      readsNotes,
      makesResearchPage(flatsForAna),
      finishJob(madePage),
    ]);
    await sharesEachForm(userId, pageId);
    expect(await copiesOf(ownerId)).toHaveLength(pageCopyForms.length);

    await forgets(userId, ownerId, { noteIds: [noteId] });

    expect(await copiesOf(ownerId)).toEqual([]);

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
    await steersWithWish(userId, ownerId);
    resolve(undefined);
    await cardsShown(1);
    expect(await pageRowsHolding(ownerId, "balcony")).toHaveLength(1);

    await forgets(userId, ownerId, {
      noteIds: [await noteIdOf(ownerId, wish)],
    });

    expect(await rowsHolding(ownerId, "balcony")).toEqual([]);
    expect(await countOf(ownerId, "billy_pages")).toBe(0);
  });

  it("deletes only the result when the job of the last Update read the forgotten Note, with its copies, and the page can be updated again", async () => {
    const { userId, ownerId, noteId } = await ownerWithWish(1_169_202);
    const pageId = await pageOfJob(userId);
    await sharesEachForm(userId, pageId);
    const olderCopies = await copiesOf(ownerId);
    scriptJobModel([
      readsNotes,
      givesNewResult(flatsForAna),
      finishJob("There is a flat with a balcony."),
    ]);
    await tapUpdate(userId, pageId);
    await cardsShown(2);
    await sharesEachForm(userId, pageId);

    await forgets(userId, ownerId, { noteIds: [noteId] });

    expect(await rowsHolding(ownerId, "balcony")).toEqual([]);
    expect(await copiesOf(ownerId)).toEqual(olderCopies);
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

  it("deletes the result of an Update that a message of a forgotten Note steered", async () => {
    const userId = 1_169_205;
    const ownerId = await ownerInWarsaw(userId);
    const pageId = await pageOfJob(userId);
    const { promise, resolve } = Promise.withResolvers<undefined>();
    scriptJobModel([
      { waitsFor: promise },
      keepWorking("The Owner has one more wish."),
      givesNewResult(flatsForAna),
      finishJob("There is one."),
    ]);
    await tapUpdate(userId, pageId);
    await steersWithWish(userId, ownerId);
    resolve(undefined);
    await cardsShown(2);
    expect(await pageRowsHolding(ownerId, "balcony for Ana")).not.toEqual([]);

    await forgets(userId, ownerId, {
      noteIds: [await noteIdOf(ownerId, wish)],
    });

    expect(await pageRowsHolding(ownerId, "balcony")).toEqual([]);
    const { drawing } = await lastValuesOf(userId, pageId);
    expect(drawing.sources["found"]).toMatchObject({
      data: null,
      problem: noValueKeptProblem,
    });
  });

  it("leaves a forgotten picture of the job on no page and in no copy", async () => {
    const userId = 1_169_203;
    const ownerId = await ownerInWarsaw(userId);
    const pageId = await pageOfJob(userId, picturePageSteps());
    await sharesEachForm(userId, pageId);
    const [picture] = await sqlIn<{ file_id: string }>(
      ownerId,
      "SELECT file_id FROM files WHERE source_event_id LIKE '%:browser:%'"
    );
    const fileId = picture?.file_id ?? "none";
    expect(await rowsHolding(ownerId, fileId)).not.toEqual([]);

    await forgets(userId, ownerId, { fileIds: [fileId] });

    expect(await rowsHolding(ownerId, fileId)).toEqual([]);
    expect(await copiesOf(ownerId)).toEqual([]);
    expect(await objectCountOf(ownerId)).toBe(0);
  });
});
