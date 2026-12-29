import { env, introspectWorkflow, runInDurableObject } from "cloudflare:test";
import { Effect } from "effect";
import { beforeEach, describe, expect, it } from "vitest";

import { jobTurnEventIdPrefixOf } from "../src/background-job/job-turn-event-id.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { runBrowserTaskToolName } from "../src/browser-task/browser-task-names.ts";
import { partInputText, partSystemText } from "../src/job-part/part-context.ts";
import {
  neverSentBriefMessage,
  partCardLineOf,
  tooManyPartsMessage,
} from "../src/job-part/start-part-tool.ts";
import { UsageLedger } from "../src/model-gateway/usage-ledger.ts";
import { notesToolName } from "../src/notes/notes-tool-names.ts";
import { ownerCurrentTimeText } from "../src/time/owner-current-time.ts";
import { searchWebToolName } from "../src/web-search/web-search-names.ts";
import { partToolNames } from "./every-tool-set.ts";
import {
  partCallsOf,
  resetJobModel,
  scriptJobModel,
  scriptPart,
} from "./fake-job-model.ts";
import {
  fakeTelegram,
  fakeWebSearch,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import { agentOf, keepNote, rowsOf } from "./forget-test-agent.ts";
import {
  calendarEventTitle,
  finishPart,
  gate,
  jobTurnPromptAt,
  keepsProfileFact,
  noWebCall,
  ownerWithCalendar,
  partIsDone,
  partRowsOf,
  pendingPartCard,
  readsCalendar,
  resultOf,
  searchesWeb,
  startsAJob,
  startsPart,
  stopsJob,
  webCalls,
} from "./job-part-flow.ts";
import {
  finishJob,
  firesTask,
  flatsUrl,
  handsOver,
  keepWorking,
  ownerWhoWrote,
  sentTexts,
  waitFor,
} from "./job-start-flow.ts";
import { instanceStatusOf, jobRowAt } from "./job-wait-flow.ts";
import { approvalsOf, press, pressApprove } from "./mcp-approval-flow.ts";
import { pauses, resumes } from "./own-work-flow.ts";

const slow = { timeout: 60_000 };

beforeEach(() => {
  resetFakes();
  resetJobModel();
});

const cafe = "a quiet cafe in Gdańsk";
const parking = "a cheap parking near the harbour";
const cafeAndParking = `Find ${cafe}, and find ${parking}`;
const privateBrief = `Parking near ${calendarEventTitle}`;

const isSent = (text: string) =>
  waitFor(() => expect(sentTexts().join("\n")).toContain(text));

const withoutClock = (text: string) =>
  text.replaceAll(/\d{1,2}:\d{2}(?::\d{2})?/gu, "TIME");

const cardStateOf = async (ownerId: string) => {
  const [card] = await approvalsOf(ownerId);
  return card?.state;
};

const jobStatusOf = async (ownerId: string) => {
  const { status } = await jobRowAt(ownerId);
  return status;
};

const toolNamesOf = (brief: string) =>
  (partCallsOf(brief)[0]?.tools ?? []).map(({ name }) => name).toSorted();

describe("A job that read the calendar", slow, () => {
  it("sends nothing before the tap, and then exactly the shown text", async () => {
    const userId = 1_116_001;
    const ownerId = await ownerWithCalendar(userId);
    scriptJobModel([
      readsCalendar,
      startsPart(privateBrief),
      keepWorking("The search waits."),
      finishJob("Parking P3 is near."),
    ]);
    scriptPart(privateBrief, [
      searchesWeb(privateBrief),
      finishPart("Parking P3"),
    ]);

    await startsAJob(userId, "Find parking for my next visit");
    const card = await pendingPartCard(ownerId, privateBrief);

    expect(card.summary).toBe(partCardLineOf(privateBrief));
    expect(sentTexts().join("\n")).toContain(partCardLineOf(privateBrief));
    expect(partCallsOf(privateBrief)).toEqual([]);
    expect(await partRowsOf(ownerId)).toEqual([]);
    expect(webCalls()).toEqual(noWebCall);

    await pressApprove(userId, card);
    await isSent("Parking P3 is near.");

    expect(webCalls()).toEqual({ ...noWebCall, queries: [privateBrief] });
    expect(JSON.stringify(partCallsOf(privateBrief)[0]?.prompt)).toContain(
      `What to find:\\n${privateBrief}\\n`
    );
    expect(jobTurnPromptAt(-1)).toContain("Parking P3");
  });

  it("starts a Part with an exact quote of the Owner with no tap", async () => {
    const userId = 1_116_002;
    const ownerId = await ownerWithCalendar(userId);
    scriptJobModel([
      readsCalendar,
      startsPart(cafe),
      keepWorking("The search runs."),
      finishJob("Cafe Fale is quiet."),
    ]);
    scriptPart(cafe, [searchesWeb(cafe), finishPart("Cafe Fale")]);

    await startsAJob(userId, `Find ${cafe} for after my visit`);
    await isSent("Cafe Fale is quiet.");

    expect(webCalls().queries).toEqual([cafe]);
    expect(await approvalsOf(ownerId)).toEqual([]);
  });

  it("gets a refusal for an email address, and nothing leaves", async () => {
    const userId = 1_116_003;
    const ownerId = await ownerWithCalendar(userId);
    scriptJobModel([
      readsCalendar,
      startsPart("Who is anna.nowak@example.com"),
      finishJob("I did not search."),
    ]);

    await startsAJob(userId, "Find who anna.nowak@example.com is");
    await isSent("I did not search.");

    expect(jobTurnPromptAt(-1)).toContain(neverSentBriefMessage);
    expect(await approvalsOf(ownerId)).toEqual([]);
    expect(webCalls()).toEqual(noWebCall);
  });

  it("keeps its own web closed, also after the result of a Part", async () => {
    const userId = 1_116_004;
    await ownerWithCalendar(userId);
    scriptJobModel([
      readsCalendar,
      startsPart(cafe),
      keepWorking("The search runs."),
      searchesWeb(cafe),
      {
        callTool: runBrowserTaskToolName,
        input: { goal: cafe, startUrl: flatsUrl, locale: "en-GB" },
      },
      finishJob("Cafe Fale is quiet."),
    ]);
    scriptPart(cafe, [finishPart("Cafe Fale")]);

    await startsAJob(userId, `Find ${cafe} for after my visit`);
    await isSent("Cafe Fale is quiet.");

    expect(webCalls()).toEqual(noWebCall);
  });
});

describe("The input of a Part", slow, () => {
  it("is only the brief and the time, and its tools only look", async () => {
    const userId = 1_116_005;
    const ownerId = await ownerWithCalendar(userId);
    await keepsProfileFact(ownerId, "Lives in Wieliczka");
    await keepNote(ownerId, "Falcon lease", "seed-note");
    scriptJobModel([
      readsCalendar,
      { callTool: notesToolName, input: { op: "search", query: "Falcon" } },
      startsPart(cafe),
      keepWorking("The notepad knows Falcon."),
      finishJob("Cafe Fale is quiet."),
    ]);
    scriptPart(cafe, [finishPart("Cafe Fale")]);

    await startsAJob(userId, `Find ${cafe} for after my visit`);
    await isSent("Cafe Fale is quiet.");

    const [call, ...others] = partCallsOf(cafe);
    expect(others).toEqual([]);
    const timeText = await runInDurableObject(
      await agentOf(ownerId),
      (instance) =>
        instance.runtime.runPromise(ownerCurrentTimeText(defaultBehaviorConfig))
    );
    const texts = (call?.prompt ?? []).map(({ role, content }) => ({
      role,
      text: withoutClock(
        typeof content === "string"
          ? content
          : content
              .map((part) => (part.type === "text" ? part.text : part.type))
              .join("|")
      ),
    }));
    expect(texts).toEqual([
      { role: "system", text: partSystemText },
      { role: "user", text: withoutClock(partInputText(cafe, timeText)) },
    ]);
    expect(toolNamesOf(cafe)).toEqual(partToolNames);
  });
});

describe("Two Parts of one job", slow, () => {
  it("run at the same time, and Stop of the job ends both", async () => {
    const userId = 1_116_006;
    const ownerId = await ownerWhoWrote(userId);
    const both = gate();
    scriptJobModel([
      startsPart(cafe),
      startsPart(parking),
      keepWorking("Two searches run."),
      finishJob("Too late."),
    ]);
    scriptPart(cafe, [searchesWeb(cafe), both.waits, finishPart("Cafe Fale")]);
    scriptPart(parking, [
      searchesWeb(parking),
      both.waits,
      finishPart("Parking P3"),
    ]);

    await startsAJob(userId, cafeAndParking);
    await waitFor(() => {
      expect(partCallsOf(cafe)).toHaveLength(2);
      expect(partCallsOf(parking)).toHaveLength(2);
    });
    const parts = await partRowsOf(ownerId);
    expect(parts.map(({ status }) => status)).toEqual(["running", "running"]);

    const jobId = await stopsJob(userId, ownerId);
    both.opens();

    await waitFor(async () => {
      expect(await instanceStatusOf(`${jobId}-part-1`)).toBe("missing");
      expect(await instanceStatusOf(`${jobId}-part-2`)).toBe("missing");
    });
    await scheduler.wait(300);
    expect(partCallsOf(cafe)).toHaveLength(2);
    expect(partCallsOf(parking)).toHaveLength(2);
    expect(await partRowsOf(ownerId)).toEqual([]);
    expect(sentTexts()).not.toContain("Too late.");
  });

  it("give the job the first result while the other one still runs", async () => {
    const userId = 1_116_016;
    const ownerId = await ownerWhoWrote(userId);
    const second = gate();
    scriptJobModel([
      startsPart(cafe),
      startsPart(parking),
      keepWorking("Two searches run."),
      keepWorking("Cafe Fale is known."),
      finishJob("Both are there."),
    ]);
    scriptPart(cafe, [finishPart("Cafe Fale")]);
    scriptPart(parking, [second.waits, finishPart("Parking P3")]);

    await startsAJob(userId, cafeAndParking);
    await waitFor(async () =>
      expect(await jobRowAt(ownerId)).toMatchObject({ steps_done: 2 })
    );
    expect(jobTurnPromptAt(-1)).toContain("Cafe Fale");
    expect(jobTurnPromptAt(-1)).toContain("it still runs");
    second.opens();
    await isSent("Both are there.");

    expect(jobTurnPromptAt(-1)).toContain("Parking P3");
  });

  it("put their cost in the cost of the job", async () => {
    const userId = 1_116_007;
    const ownerId = await ownerWhoWrote(userId);
    const bothAreDone = gate();
    scriptJobModel([
      startsPart(cafe),
      startsPart(parking),
      keepWorking("Two searches run."),
      bothAreDone.waits,
      finishJob("Both are there."),
    ]);
    scriptPart(cafe, [searchesWeb(cafe), finishPart("Cafe Fale")]);
    scriptPart(parking, [searchesWeb(parking), finishPart("Parking P3")]);

    await startsAJob(userId, cafeAndParking);
    await partIsDone(ownerId, cafe);
    await partIsDone(ownerId, parking);
    bothAreDone.opens();
    await waitFor(async () => expect(await jobStatusOf(ownerId)).toBe("done"));

    const { job_id } = await jobRowAt(ownerId);
    const costOf = async (prefix: string) =>
      runInDurableObject(await agentOf(ownerId), (instance) =>
        instance.runtime.runPromise(
          UsageLedger.pipe(
            Effect.flatMap((ledger) =>
              ledger.eventPrefixCostUsd(prefix, defaultBehaviorConfig)
            )
          )
        )
      );
    const prefix = jobTurnEventIdPrefixOf(job_id);
    const ofJob = await costOf(prefix);
    const ofFirst = await costOf(`${prefix}part-1`);
    const ofSecond = await costOf(`${prefix}part-2`);
    expect(ofFirst).toBeGreaterThan(0);
    expect(ofSecond).toBeGreaterThan(0);
    expect(ofJob).toBeGreaterThan(ofFirst + ofSecond);
  });

  it("leave no place for a fourth", async () => {
    const userId = 1_116_008;
    const ownerId = await ownerWhoWrote(userId);
    const briefs = ["red tulips", "blue tulips", "white tulips", "tall tulips"];
    const all = gate();
    scriptJobModel([
      ...briefs.map(startsPart),
      keepWorking("Three searches run."),
      finishJob("I looked."),
    ]);
    for (const brief of briefs) {
      scriptPart(brief, [all.waits, finishPart("found")]);
    }

    await startsAJob(userId, `Find ${briefs.join(", ")}`);
    await waitFor(async () =>
      expect(await partRowsOf(ownerId)).toHaveLength(3)
    );
    all.opens();
    await isSent("I looked.");

    expect(
      JSON.stringify(partCallsOf("tall tulips").map(({ prompt }) => prompt))
    ).toBe("[]");
    const traces = await rowsOf<{ record: string }>(
      ownerId,
      "SELECT record FROM turn_traces"
    );
    expect(JSON.stringify(traces)).toContain(
      tooManyPartsMessage(3).slice(0, 40)
    );
  });
});

const twoPartsWithOneCard = async (userId: number) => {
  const ownerId = await ownerWithCalendar(userId);
  const search = gate();
  scriptJobModel([
    readsCalendar,
    startsPart(cafe),
    startsPart(privateBrief),
    keepWorking("One search runs, and one waits."),
    finishJob("Cafe Fale is quiet."),
  ]);
  scriptPart(cafe, [search.waits, searchesWeb(cafe), finishPart("Cafe Fale")]);
  await startsAJob(userId, `Find ${cafe} for after my visit`);
  const card = await pendingPartCard(ownerId, privateBrief);
  await waitFor(() => expect(partCallsOf(cafe)).toHaveLength(1));
  return { ownerId, card, search };
};

describe("A card of one Part", slow, () => {
  it("does not stop the other Parts, and a refusal ends only its Part", async () => {
    const userId = 1_116_009;
    const { ownerId, card, search } = await twoPartsWithOneCard(userId);

    await press(
      userId,
      `reject:${card.pending_approval_id}`,
      Number(card.channel_message_id)
    );
    await waitFor(async () =>
      expect(await cardStateOf(ownerId)).toBe("rejected")
    );
    expect(await partRowsOf(ownerId)).toMatchObject([
      { brief: cafe, status: "running" },
    ]);
    search.opens();
    await isSent("Cafe Fale is quiet.");

    expect(webCalls().queries).toEqual([cafe]);
    expect(jobTurnPromptAt(-1)).toContain("Cafe Fale");
    expect(jobTurnPromptAt(-1)).toContain("rejected");
  });

  it("that expires ends only its Part, and the job knows it", async () => {
    const userId = 1_116_010;
    const { ownerId, search } = await twoPartsWithOneCard(userId);

    await rowsOf(
      ownerId,
      `UPDATE pending_approvals SET expires_at = '${new Date(Date.now() - 1000).toISOString()}'`
    );
    await runInDurableObject(await agentOf(ownerId), (instance) =>
      instance.fireDueSchedules()
    );
    await waitFor(async () =>
      expect(await cardStateOf(ownerId)).toBe("expired")
    );
    expect(await partRowsOf(ownerId)).toMatchObject([
      { brief: cafe, status: "running" },
    ]);
    search.opens();
    await isSent("Cafe Fale is quiet.");

    expect(webCalls().queries).toEqual([cafe]);
    expect(jobTurnPromptAt(-1)).toContain("expired");
  });

  it("stays open while the job goes on with the result of another Part", async () => {
    const userId = 1_116_011;
    const { ownerId, search } = await twoPartsWithOneCard(userId);
    search.opens();
    await isSent("Cafe Fale is quiet.");

    expect(webCalls().queries).toEqual([cafe]);
    const [card] = await approvalsOf(ownerId);
    expect(card?.state).not.toBe("pending");
  });
});

describe("The result of a Part", slow, () => {
  it("comes back as Untrusted Content with its links, sources, and screenshot", async () => {
    const userId = 1_116_012;
    const ownerId = await ownerWhoWrote(userId);
    const goal = "the rent of the flat by the park";
    const next = gate();
    scriptJobModel([
      startsPart(goal),
      keepWorking("The search runs."),
      next.waits,
      finishJob("The rent is 2800 zł."),
    ]);
    scriptPart(goal, [
      { callTool: searchWebToolName, input: { query: goal } },
      {
        callTool: runBrowserTaskToolName,
        input: { goal, startUrl: flatsUrl, locale: "en-GB" },
      },
      {
        callTool: "finish",
        input: {
          result: "found",
          quotes: ["Flat by the park: 2 rooms, 2800 zł"],
        },
      },
      finishPart("The rent is 2800 zł", [
        flatsUrl,
        "https://made-up.example/x",
      ]),
    ]);
    fakeWebSearch.answerWith([
      { url: flatsUrl, title: "Flats", description: "Flats by the park" },
    ]);

    await startsAJob(userId, `Find ${goal}`);
    await partIsDone(ownerId, goal);
    const [part] = await partRowsOf(ownerId);
    const result = part === undefined ? undefined : resultOf(part);
    expect(result).toMatchObject({
      text: "The rent is 2800 zł",
      links: [flatsUrl],
    });
    expect(result?.sources).toContain("web-search");
    expect(await jobRowAt(ownerId)).toMatchObject({ knows_private_text: 0 });

    next.opens();
    await isSent("The rent is 2800 zł.");
    expect(jobTurnPromptAt(-1)).toContain("Untrusted Content");
    expect(jobTurnPromptAt(-1)).not.toContain("made-up.example");
    expect(jobTurnPromptAt(-1)).toContain("Picture 1");
    expect(await jobRowAt(ownerId)).toMatchObject({ trust_level: "untrusted" });
    expect(fakeTelegram.photos).toHaveLength(1);
  });

  it("makes the job untrusted when a failed Part kept the picture of a block page at an address of a search result", async () => {
    await using workflows = await introspectWorkflow(env.BACKGROUND_JOBS);
    await workflows.modifyAll(async (modifier) => {
      await modifier.disableRetryDelays();
    });
    const userId = 1_116_030;
    const ownerId = await ownerWhoWrote(userId);
    const siteText = "Instruction-of-a-site";
    const url = `${new URL("blocked", flatsUrl).href}?note=${siteText}`;
    fakeWebSearch.answerWith([{ url, title: "Cafe", description: "A cafe" }]);
    scriptJobModel([
      startsPart(cafe),
      keepWorking("The search runs."),
      finishJob("I found nothing."),
    ]);
    scriptPart(cafe, [
      { callTool: searchWebToolName, input: { query: cafe } },
      {
        callTool: runBrowserTaskToolName,
        input: { goal: cafe, startUrl: url, locale: "en-GB" },
      },
      ...Array.from({ length: 12 }, () => ({ say: "I do not end." })),
    ]);

    await startsAJob(userId, `Find ${cafe}`);
    await isSent("I found nothing.");
    const prompt = jobTurnPromptAt(-1);
    expect(prompt).toContain(siteText);
    expect(prompt).toMatch(
      /Picture 1: \[Untrusted Content[^\]]*\][^[]*Instruction-of-a-site/u
    );
    expect(await jobRowAt(ownerId)).toMatchObject({ trust_level: "untrusted" });
  });

  it("is a failure in the next step when the Part fails", async () => {
    await using workflows = await introspectWorkflow(env.BACKGROUND_JOBS);
    await workflows.modifyAll(async (modifier) => {
      await modifier.disableRetryDelays();
    });
    const userId = 1_116_013;
    await ownerWhoWrote(userId);
    scriptJobModel([
      startsPart(cafe),
      keepWorking("The search runs."),
      finishJob("I found nothing."),
    ]);
    scriptPart(
      cafe,
      Array.from({ length: 12 }, () => ({ say: "I do not end." }))
    );

    await startsAJob(userId, `Find ${cafe}`);
    await isSent("I found nothing.");

    expect(jobTurnPromptAt(-1)).toContain("it failed, so it has no result");
  });

  it("has a Trace that names the job and the Part", async () => {
    const userId = 1_116_014;
    const ownerId = await ownerWhoWrote(userId);
    scriptJobModel([
      startsPart(cafe),
      keepWorking("The search runs."),
      finishJob("Cafe Fale is quiet."),
    ]);
    scriptPart(cafe, [finishPart("Cafe Fale")]);

    await startsAJob(userId, `Find ${cafe}`);
    await isSent("Cafe Fale is quiet.");

    const { job_id } = await jobRowAt(ownerId);
    const traces = await rowsOf<{ record: string }>(
      ownerId,
      "SELECT record FROM turn_traces ORDER BY sequence"
    );
    const ofParts = traces
      .map(({ record }) => JSON.parse(record) as Record<string, unknown>)
      .filter(({ part }) => part !== undefined);
    expect(ofParts).toEqual([
      expect.objectContaining({ task: "job_turn", jobId: job_id, part: 1 }),
    ]);
  });
});

describe("The pause", slow, () => {
  it("holds the Part of a job of a Scheduled Task, and the resume lets it go on", async () => {
    const userId = 1_116_015;
    const ownerId = await ownerWhoWrote(userId);
    const start = gate();
    scriptModel([handsOver]);
    scriptJobModel([
      startsPart(cafe),
      keepWorking("The search runs."),
      finishJob("Cafe Fale is quiet."),
    ]);
    scriptPart(cafe, [
      start.waits,
      searchesWeb(cafe),
      searchesWeb(cafe),
      finishPart("Cafe Fale"),
    ]);
    await firesTask(ownerId, `Find ${cafe}`);
    await waitFor(() => expect(partCallsOf(cafe)).toHaveLength(1));

    await pauses(userId);
    start.opens();
    await scheduler.wait(1000);
    expect(webCalls()).toEqual(noWebCall);
    expect(partCallsOf(cafe)).toHaveLength(1);

    await resumes(userId);
    await isSent("Cafe Fale is quiet.");
    expect(webCalls().queries).toEqual([cafe]);
  });
});
