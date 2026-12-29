import { runInDurableObject } from "cloudflare:test";
import { Effect } from "effect";
import { beforeEach, describe, expect, it } from "vitest";

import { BackgroundJobs } from "../src/background-job/background-jobs.ts";
import { notesToolName } from "../src/notes/notes-tool-names.ts";
import {
  partCallsOf,
  resetJobModel,
  scriptJobModel,
  scriptPart,
} from "./fake-job-model.ts";
import { resetFakes } from "./fakes.ts";
import {
  agentOf,
  everyStoreText,
  keepNote,
  noteIdOf,
  rowsOf,
} from "./forget-test-agent.ts";
import {
  finishPart,
  gate,
  keepsProfileFact,
  partRowsOf,
  pendingPartCard,
  searchesWeb,
  startsAJob,
  startsPart,
  webCalls,
} from "./job-part-flow.ts";
import {
  finishJob,
  jobsOf,
  keepWorking,
  ownerWhoWrote,
  sentTexts,
  waitFor,
} from "./job-start-flow.ts";
import { instanceStatusOf, jobRowAt, jobRowsOf } from "./job-wait-flow.ts";
import { approvalsOf, pressApprove } from "./mcp-approval-flow.ts";
import { approveForget, askToForget } from "./trigger-forget-flow.ts";

const slow = { timeout: 60_000 };

beforeEach(() => {
  resetFakes();
  resetJobModel();
});

const isStatusOfAnsweredCard = (row: string) =>
  row.startsWith("conversation_messages") &&
  row.includes('"kind":"approval_status"');

describe("A Forget of a Note that is in a Part Brief", slow, () => {
  it("ends the running Part, the card of the other Part, and the job", async () => {
    const userId = 1_116_101;
    const ownerId = await ownerWhoWrote(userId);
    await keepNote(ownerId, "Falcon lease", "seed-note");
    const approved = "price of a Falcon lease";
    const waiting = "end of a Falcon lease";
    const search = gate();
    scriptJobModel([
      { callTool: notesToolName, input: { op: "search", query: "Falcon" } },
      startsPart(approved),
      startsPart(waiting),
      keepWorking("Two Falcon searches wait."),
      finishJob("Too late."),
    ]);
    scriptPart(approved, [
      search.waits,
      searchesWeb(approved),
      finishPart("A Falcon lease costs 100"),
    ]);
    await startsAJob(userId, "Look at my papers");
    const card = await pendingPartCard(ownerId, approved);
    await pendingPartCard(ownerId, waiting);
    await pressApprove(userId, card);
    await waitFor(() => expect(partCallsOf(approved)).toHaveLength(1));
    const { job_id } = await jobRowAt(ownerId);

    const forget = await askToForget(userId, ownerId, {
      noteIds: [await noteIdOf(ownerId, "Falcon lease")],
    });
    await approveForget(userId, forget);
    search.opens();
    await scheduler.wait(500);

    expect(await jobRowsOf(ownerId)).toEqual([]);
    expect(await partRowsOf(ownerId)).toEqual([]);
    expect(await instanceStatusOf(`${job_id}-part-1`)).toBe("missing");
    expect(webCalls().queries).toEqual([]);
    expect(sentTexts()).not.toContain("Too late.");
    const cards = await approvalsOf(ownerId);
    expect(cards.filter(({ state }) => state === "pending")).toEqual([]);
    const stored = await everyStoreText(ownerId);
    expect(
      stored.filter(
        (row) => row.includes("Falcon") && !isStatusOfAnsweredCard(row)
      )
    ).toEqual([]);
  });
});

describe("A Forget of a Profile fact that is in a Part Brief", slow, () => {
  it("ends the running Part, the card of the other Part, and the job", async () => {
    const userId = 1_116_103;
    const ownerId = await ownerWhoWrote(userId);
    await keepsProfileFact(ownerId, "Lives in Wieliczka");
    const approved = "hotels in Wieliczka";
    const waiting = "trains to Wieliczka";
    const search = gate();
    scriptJobModel([
      startsPart(approved),
      startsPart(waiting),
      keepWorking("Two searches wait."),
      finishJob("Too late."),
    ]);
    scriptPart(approved, [
      search.waits,
      searchesWeb(approved),
      finishPart("Hotel Sol"),
    ]);
    await startsAJob(userId, "Plan my weekend");
    const card = await pendingPartCard(ownerId, approved);
    await pendingPartCard(ownerId, waiting);
    await pressApprove(userId, card);
    await waitFor(() => expect(partCallsOf(approved)).toHaveLength(1));
    const [entry] = await rowsOf<{ entry_id: string }>(
      ownerId,
      "SELECT entry_id FROM profile_entries"
    );

    const forget = await askToForget(userId, ownerId, {
      profileEntryIds: [entry?.entry_id ?? ""],
    });
    await approveForget(userId, forget);
    search.opens();
    await scheduler.wait(500);

    expect(await jobRowsOf(ownerId)).toEqual([]);
    expect(await partRowsOf(ownerId)).toEqual([]);
    expect(webCalls().queries).toEqual([]);
    const cards = await approvalsOf(ownerId);
    expect(cards.filter(({ state }) => state === "pending")).toEqual([]);
  });
});

describe("A tool call that runs again", slow, () => {
  it("starts its Part once", async () => {
    const userId = 1_116_102;
    const ownerId = await ownerWhoWrote(userId);
    const step = gate();
    scriptJobModel([step.waits, finishJob("I looked.")]);
    await startsAJob(userId, "Find a cafe");
    const [job] = await waitFor(async () => {
      const jobs = await jobsOf(ownerId);
      expect(jobs).toHaveLength(1);
      return jobs;
    });
    const start = {
      jobId: job?.job_id ?? "",
      stepNumber: 1,
      toolCallId: "call-1",
      brief: "a cafe",
      mostOpenParts: 1,
    };

    const outcomes = await runInDurableObject(
      await agentOf(ownerId),
      (instance) =>
        instance.runtime.runPromise(
          Effect.gen(function* startsTwiceEffect() {
            const { parts } = yield* BackgroundJobs;
            return [
              yield* parts.start(start),
              yield* parts.start(start),
              yield* parts.start({ ...start, toolCallId: "call-2" }),
            ];
          })
        )
    );

    expect(outcomes).toEqual(["Started", "Started", "TooManyOpen"]);
    expect(await partRowsOf(ownerId)).toHaveLength(1);
    step.opens();
    await waitFor(() => expect(sentTexts()).toContain("I looked."));
  });
});
