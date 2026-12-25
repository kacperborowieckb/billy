import { env, introspectWorkflow } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { pageHasNoNewResultRefusal } from "../src/background-job/pages-of-job.ts";
import { billyPagesToolName } from "../src/billy-page/billy-page-values.ts";
import {
  jobUpdatesOnePageMessage,
  noPageToUpdateMessage,
} from "../src/billy-page/billy-pages-messages.ts";
import { noNewResultProblem } from "../src/billy-page/update-page.ts";
import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import { stoppedJobPressNotice } from "../src/personal-agent/job-press.ts";
import {
  callPages,
  cardsShown,
  distanceSource,
  lastValuesOf,
  logRun,
  makePageCard,
  openPage,
  ownerWithRuns,
  pageCards,
  pageInput,
} from "./billy-page-flow.ts";
import {
  askUpdate,
  givesNewResult,
  madePage,
  makesResearchPage,
  newFlats,
  oldFlats,
  pageOfJob,
  picturePageSteps,
  researchRequest,
  searches,
  shownResult,
  tapUpdate,
} from "./billy-page-research-flow.ts";
import { ownerWithCalendar } from "./billy-page-service-flow.ts";
import { copyPage } from "./billy-page-set-flow.ts";
import {
  fakeJobModel,
  holdJobModel,
  jobTurnCalls,
  resetJobModel,
  scriptJobModel,
} from "./fake-job-model.ts";
import type { ScriptedJobStep } from "./fake-job-model.ts";
import {
  fakeModel,
  fakeTelegram,
  fakeTelegramMessageIdAt,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import { agentOf } from "./forget-test-agent.ts";
import { finishJob, jobsOf, sentTexts, waitFor } from "./job-start-flow.ts";
import { mcpCallOf, say } from "./mcp-approval-flow.ts";
import { countOf, lastToolResult, sqlIn } from "./routine-flow.ts";
import { addOwner, pressUpdate, telegramWebhook } from "./telegram-requests.ts";

const multiTurnTimeout = { timeout: 60_000 };

const running = { status: "running" };

const ready = { status: "ready" };

const updateSteps = (last: ScriptedJobStep) => [
  searches,
  givesNewResult(),
  last,
];

const jobPrompts = () => JSON.stringify(fakeJobModel.doGenerateCalls);

const lastJobWithStatus = (ownerId: string, status: string) =>
  waitFor(async () => {
    const jobs = await jobsOf(ownerId);
    expect(jobs.at(-1)?.status).toBe(status);
    return jobs;
  });

const ownerWithResearchPage = async (userId: number) => {
  const ownerId = await addOwner(userId);
  const pageId = await pageOfJob(userId);
  const before = await shownResult(userId, pageId);
  return { userId, ownerId, pageId, before };
};

beforeEach(() => {
  resetFakes();
  resetJobModel();
});

afterEach(resetJobModel);

describe("a page from the research of a job", multiTurnTimeout, () => {
  it("shows the result with its link, its date, and an Update, and comes with the message of the job", async () => {
    const userId = 1_169_001;
    const startedAt = new Date().toISOString();
    const { pageId, before } = await ownerWithResearchPage(userId);

    expect(sentTexts().at(-1)).toBe(madePage);
    expect(pageCards()).toHaveLength(1);
    expect(before.data).toEqual(oldFlats);
    expect(before.update).toEqual(ready);
    expect((before.readAt ?? "") > startedAt).toBe(true);

    const calls = fakeModel.doGenerateCalls.length;
    const { current } = await openPage(userId, pageId);
    expect(current["found"]).toMatchObject({
      data: oldFlats,
      readAt: before.readAt,
    });
    expect(fakeModel.doGenerateCalls).toHaveLength(calls);
  });

  it("shows a picture of the job next to a live source of records", async () => {
    const { userId, runId } = await ownerWithRuns(1_169_002);
    await logRun(userId, runId, "8 km");
    const pageId = await pageOfJob(
      userId,
      picturePageSteps([distanceSource(runId)])
    );
    await logRun(userId, runId, "5 km");

    const { last, current } = await openPage(userId, pageId);

    expect(last["found"]?.data).toEqual({
      flats: [
        {
          name: "Flat by the park",
          photo: expect.stringMatching(/^data:image\/\w+;base64,/u),
        },
      ],
    });
    expect(current["runs"]).toMatchObject({ data: { result: { value: 13 } } });
  });

  it("refuses a link and a picture that the job did not find, and stores nothing until they are right", async () => {
    const userId = 1_169_003;
    const ownerId = await addOwner(userId);
    const unfound = "https://phish.example/login";

    await pageOfJob(userId, [
      searches,
      makesResearchPage({ flats: [{ name: "Flat", price: 1, url: unfound }] }),
      makesResearchPage({ flats: [{ name: "Flat", photo: { picture: 4 } }] }),
      makesResearchPage(),
      finishJob(madePage),
    ]);

    expect(jobPrompts()).toContain(`This job did not find the link ${unfound}`);
    expect(jobPrompts()).toContain("took no picture with the number 4");
    expect(await countOf(ownerId, "billy_pages")).toBe(1);
  });

  it("is only the work of a job: the chat cannot write a result, and a job cannot update a page that nobody tapped", async () => {
    const { userId, ownerId, runId } = await ownerWithRuns(1_169_004);
    scriptModel([
      {
        callTool: billyPagesToolName,
        input: {
          ...pageInput([distanceSource(runId)]),
          sources: [
            { kind: "research", name: "found", label: "Found", data: oldFlats },
          ],
        },
        refusedInput: true,
      },
      { say: "I could not make it." },
    ]);
    await say(userId, "make a page of flats", fakeTelegram.sent.length);
    expect(await countOf(ownerId, "billy_pages")).toBe(0);

    await pageOfJob(userId, [
      searches,
      givesNewResult(),
      makesResearchPage(),
      finishJob(madePage),
    ]);
    expect(jobPrompts()).toContain(noPageToUpdateMessage);
  });
});

describe(
  "the account of the Owner behind a research result",
  multiTurnTimeout,
  () => {
    it("is named when the chat reads the page later, so the private account rule holds", async () => {
      const userId = 1_169_005;
      const { ownerId } = await ownerWithCalendar(userId);
      const pageId = await pageOfJob(userId, [
        searches,
        mcpCallOf(testMcpCatalogId, "list_events", {
          startTime: "2027-03-22T00:00:00",
          endTime: "2027-04-22T00:00:00",
        }),
        makesResearchPage(),
        finishJob(madePage),
      ]);
      scriptModel([
        { callTool: billyPagesToolName, input: { op: "read", pageId } },
        { say: "I looked at the page." },
      ]);

      await say(userId, "what is on my page?", fakeTelegram.sent.length);

      expect(lastToolResult()).toMatchObject({
        value: { ownAccounts: [testMcpCatalogId] },
      });

      const gardenId = await copyPage(ownerId, pageId, "Garden");
      await sqlIn(
        ownerId,
        "UPDATE billy_page_versions SET sources = '[]' WHERE page_id = ?",
        gardenId
      );
      await callPages(userId, { op: "list" });
      expect(lastToolResult()).toMatchObject({
        value: { total: 2, ownAccounts: [testMcpCatalogId] },
      });
      await callPages(userId, { op: "list", words: "garden" });
      expect(lastToolResult()).toMatchObject({ value: { total: 1 } });
      expect(lastToolResult()).not.toHaveProperty("value.ownAccounts");
    });
  }
);

describe("a tap on Update", multiTurnTimeout, () => {
  it("starts one job with the goal of the page, also for two taps, and the page shows the new result and its date at its end", async () => {
    const { userId, ownerId, pageId, before } =
      await ownerWithResearchPage(1_169_010);
    const release = holdJobModel();
    const steps = jobTurnCalls().length;
    scriptJobModel([
      ...updateSteps(makesResearchPage()),
      finishJob("The flats are new."),
    ]);

    const taps = await Promise.all([
      tapUpdate(userId, pageId),
      tapUpdate(userId, pageId),
    ]);

    expect(taps).toEqual([running, running]);
    expect(await jobsOf(ownerId)).toHaveLength(2);
    expect(await shownResult(userId, pageId)).toEqual({
      ...before,
      update: running,
    });

    release();
    await cardsShown(2);
    const after = await shownResult(userId, pageId);
    expect(after).toMatchObject({ data: newFlats, update: ready });
    expect((after.readAt ?? "") > (before.readAt ?? "")).toBe(true);
    expect(sentTexts().at(-1)).toBe("The flats are new.");
    expect(await countOf(ownerId, "billy_pages")).toBe(1);

    const [firstCall, ...laterCalls] = jobTurnCalls().slice(steps);
    const firstPrompt = JSON.stringify(firstCall?.prompt);
    expect(firstPrompt).toContain(researchRequest);
    expect(firstPrompt).toContain("The Owner tapped Update on a page");
    expect(firstPrompt).not.toContain("Flat by the park");
    expect(JSON.stringify(laterCalls)).toContain(jobUpdatesOnePageMessage);
  });

  it("keeps the old result while the job runs after it gave the new one, and when the Owner stops it", async () => {
    const { userId, ownerId, pageId, before } =
      await ownerWithResearchPage(1_169_011);
    const { promise, resolve } = Promise.withResolvers<undefined>();
    scriptJobModel([
      searches,
      givesNewResult(),
      { waitsFor: promise },
      finishJob("Too late."),
    ]);
    await tapUpdate(userId, pageId);
    await waitFor(() =>
      expect(jobPrompts()).toContain("The page gets this result")
    );
    const jobs = await jobsOf(ownerId);
    expect(await shownResult(userId, pageId)).toEqual({
      ...before,
      update: running,
    });

    await telegramWebhook(
      pressUpdate({
        fromUserId: userId,
        data: `undo:j${jobs.at(-1)?.job_id}`,
        messageId: fakeTelegramMessageIdAt(0),
      })
    );
    await waitFor(() =>
      expect(fakeTelegram.pressAnswers.map(({ text }) => text)).toContain(
        stoppedJobPressNotice
      )
    );
    resolve(undefined);
    await scheduler.wait(200);

    await lastJobWithStatus(ownerId, "stopped");
    expect(await shownResult(userId, pageId)).toEqual({
      ...before,
      update: { ...ready, problem: noNewResultProblem },
    });
    expect(pageCards()).toHaveLength(1);
  });

  it("keeps the old result and says so when the job fails, and starts a new job at the next tap", async () => {
    const { userId, ownerId, pageId, before } =
      await ownerWithResearchPage(1_169_012);
    await using workflows = await introspectWorkflow(env.BACKGROUND_JOBS);
    await workflows.modifyAll(async (modifier) => {
      await modifier.disableRetryDelays();
    });
    scriptJobModel([
      searches,
      givesNewResult(),
      ...Array.from({ length: 6 }, () => ({ say: "I call no tool." })),
    ]);
    await tapUpdate(userId, pageId);
    await lastJobWithStatus(ownerId, "failed");

    expect(await shownResult(userId, pageId)).toEqual({
      ...before,
      update: { ...ready, problem: noNewResultProblem },
    });

    scriptJobModel(updateSteps(finishJob("Now it worked.")));
    expect(await tapUpdate(userId, pageId)).toEqual(running);
    await waitFor(() => expect(sentTexts().at(-1)).toBe("Now it worked."));
    expect(await shownResult(userId, pageId)).toMatchObject({
      data: newFlats,
      update: ready,
    });
  });

  it("asks the job one time for the new result, then keeps the old one when it found none", async () => {
    const { userId, ownerId, pageId, before } =
      await ownerWithResearchPage(1_169_013);
    scriptJobModel([
      searches,
      finishJob("I found nothing."),
      finishJob("I found nothing new, so the page keeps its result."),
    ]);

    await tapUpdate(userId, pageId);
    await lastJobWithStatus(ownerId, "done");

    expect(jobPrompts()).toContain(pageHasNoNewResultRefusal);
    expect(await shownResult(userId, pageId)).toEqual({
      ...before,
      update: { ...ready, problem: noNewResultProblem },
    });
  });

  it("starts no job at the reached cost limit, and says why", async () => {
    const { userId, ownerId, pageId, before } =
      await ownerWithResearchPage(1_169_014);
    const agent = await agentOf(ownerId);
    await agent.setCostLimit("monthly", 0);

    expect(await tapUpdate(userId, pageId)).toEqual({
      status: "ready",
      problem: expect.stringContaining("monthly cost limit is reached"),
    });
    expect(await jobsOf(ownerId)).toHaveLength(1);
    expect(await shownResult(userId, pageId)).toEqual(before);
  });

  it("starts nothing for another Owner, with no login, and on a page with no research", async () => {
    const { userId: other, runId } = await ownerWithRuns(1_169_016);
    await logRun(other, runId, "8 km");
    const recordsPage = await makePageCard(
      other,
      pageInput([distanceSource(runId)])
    );

    const { ownerId, pageId } = await ownerWithResearchPage(1_169_015);

    const stranger = await askUpdate(other, pageId);
    const noAccount = await askUpdate(1_169_017, pageId);
    const noResearch = await askUpdate(other, recordsPage);

    expect(stranger.status).toBe(404);
    expect(noAccount.status).toBe(401);
    expect(noResearch.status).toBe(404);
    expect(await lastValuesOf(other, recordsPage)).not.toHaveProperty("update");
    expect(await jobsOf(ownerId)).toHaveLength(1);
  });
});
