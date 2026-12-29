import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";

import { contactDetailMark } from "../src/contact-details/contact-detail-mask.ts";
import { contactDetailsToolName } from "../src/contact-details/contact-details-tool-name.ts";
import { startPartToolName } from "../src/job-part/part-values.ts";
import type { LabRunLink, OpenedLabRun } from "../src/lab/lab-run-schema.ts";
import { notesToolName } from "../src/notes/notes-tool-names.ts";
import { redactedMark } from "../src/tracing/redactor.ts";
import { resetJobModel, scriptJobModel, scriptPart } from "./fake-job-model.ts";
import type { ScriptedJobStep } from "./fake-job-model.ts";
import { fakeTelegram, resetFakes, scriptModel } from "./fakes.ts";
import {
  everyStoreText,
  keepNote,
  noteIdOf,
  rowsOf,
} from "./forget-test-agent.ts";
import { finishPart, keepsProfileFact, startsAJob } from "./job-part-flow.ts";
import {
  finishJob,
  firesTask,
  handsOver,
  keepWorking,
  ownerWhoWrote,
  sentTexts,
  waitFor,
} from "./job-start-flow.ts";
import { labRunsOf, openLabRun } from "./lab-routes.ts";
import { say } from "./mcp-approval-flow.ts";
import { approveForget, askToForget } from "./trigger-forget-flow.ts";

const slow = { timeout: 60_000 };

const brief = "the larger of the two made-up flats";

const jobResult = "The second flat is larger.";

const jobIsReported = () =>
  waitFor(() => expect(sentTexts().join("\n")).toContain(jobResult));

const scriptsJobWithPart = () => {
  const startsPart: ScriptedJobStep = {
    callTool: startPartToolName,
    input: { brief },
    thinking: "A Part can compare the flats.",
    text: "I start a Part.",
  };
  scriptJobModel([
    startsPart,
    keepWorking("The Part compares the flats."),
    finishJob(jobResult),
  ]);
  scriptPart(brief, [finishPart("The second flat")]);
};

const openedJobRunsOf = async (ownerId: string) => {
  const runs = await labRunsOf(ownerId);
  return Promise.all(
    runs
      .filter(({ kind }) => kind === "job_turn")
      .map(({ id }) => openLabRun(ownerId, id))
  );
};

const namesOf = (links: readonly LabRunLink[] | undefined) =>
  links?.map(({ name }) => name);

const jobOf = ({ jobs }: OpenedLabRun) => {
  const [job] = jobs;
  if (job === undefined) {
    throw new Error("The run names no job");
  }
  return job;
};

const responseTextOf = ({ steps }: OpenedLabRun) =>
  JSON.stringify(steps.map(({ response }) => response));

beforeEach(() => {
  resetFakes();
  resetJobModel();
});

describe("the runs of a Background Job in the Lab", slow, () => {
  it("link the reply, the job, each Job Turn, and the Part both ways, with exact requests and the step text", async () => {
    const userId = 1_336_001;
    const ownerId = await ownerWhoWrote(userId);
    scriptsJobWithPart();
    await startsAJob(userId, `Find ${brief}`);
    await jobIsReported();

    const opened = await openedJobRunsOf(ownerId);
    const [turn] = opened;
    if (turn === undefined) {
      throw new Error("The job left no run");
    }
    const { startedBy, runs } = jobOf(turn);
    const starter = await openLabRun(ownerId, startedBy[0]?.id ?? "");

    expect(namesOf(runs)?.toSorted()).toEqual([
      "Job Turn 1",
      "Job Turn 2",
      "Part 1, started by Job Turn 1",
    ]);
    expect(starter.run.kind).toBe("reply");
    expect(jobOf(starter).runs).toEqual(runs);
    expect(opened.map((run) => jobOf(run))).toEqual(
      opened.map(() => jobOf(turn))
    );
    for (const { request } of opened) {
      expect(request).toMatchObject({
        state: "kept",
        moment: { system: { marks: [] }, toolDefinitions: { marks: [] } },
      });
    }
    const texts = opened.map(responseTextOf).join("\n");
    expect(texts).toContain("A Part can compare the flats.");
    expect(texts).toContain("I start a Part.");
  });

  it("are reached from the wake of a Scheduled Task", async () => {
    const userId = 1_336_002;
    const ownerId = await ownerWhoWrote(userId);
    scriptModel([handsOver]);
    scriptJobModel([finishJob(jobResult)]);
    await firesTask(ownerId, `Find ${brief}`);
    await jobIsReported();

    const [turn] = await openedJobRunsOf(ownerId);
    const starter = turn && jobOf(turn).startedBy[0];
    const wake = await openLabRun(ownerId, starter?.id ?? "");

    expect(wake.run.kind).not.toBe("job_turn");
    expect(namesOf(jobOf(wake).runs)).toEqual(["Job Turn 1"]);
  });
});

describe("a Forget", slow, () => {
  it("of a Note removes the step text of the job that read it", async () => {
    const userId = 1_336_011;
    const ownerId = await ownerWhoWrote(userId);
    await keepNote(ownerId, "Falcon lease", "seed-note");
    scriptJobModel([
      { callTool: notesToolName, input: { op: "search", query: "Falcon" } },
      { ...finishJob(jobResult), thinking: "The Falcon lease is a Note." },
    ]);
    await startsAJob(userId, "Look at my papers");
    await jobIsReported();
    const before = await everyStoreText(ownerId);
    expect(
      before.filter((row) => row.startsWith("trace_step_responses")).join("\n")
    ).toContain("The Falcon lease is a Note.");

    await approveForget(
      userId,
      await askToForget(userId, ownerId, {
        noteIds: [await noteIdOf(ownerId, "Falcon lease")],
      })
    );

    const after = await everyStoreText(ownerId);
    expect(after.filter((row) => row.includes("Falcon"))).toEqual([]);
    expect(await openedJobRunsOf(ownerId)).toEqual([]);
  });

  it("of a Profile fact removes and marks the step text of the replies that had it", async () => {
    const userId = 1_336_012;
    const ownerId = await ownerWhoWrote(userId);
    await keepsProfileFact(ownerId, "Lives in Wieliczka");
    scriptModel([
      {
        say: "Lives in Wieliczka, so I look for trains there.",
        callTools: [
          { tool: notesToolName, input: { op: "search", query: "trains" } },
        ],
      },
      { say: "No Note names a train." },
    ]);
    await say(userId, "When is my train?", fakeTelegram.sent.length);
    const [reply] = await labRunsOf(ownerId);
    const runId = reply?.id ?? "";
    expect(responseTextOf(await openLabRun(ownerId, runId))).toContain(
      "Lives in Wieliczka"
    );
    const [entry] = await rowsOf<{ entry_id: string }>(
      ownerId,
      "SELECT entry_id FROM profile_entries WHERE text = 'Lives in Wieliczka'"
    );

    await approveForget(
      userId,
      await askToForget(userId, ownerId, {
        profileEntryIds: [entry?.entry_id],
      })
    );

    const opened = await openLabRun(ownerId, runId);
    expect(JSON.stringify(opened)).not.toContain("Wieliczka");
    expect(opened.steps.map(({ response }) => response)).toEqual([
      { content: null, marks: ["removed_by_forget"] },
      { content: null, marks: ["removed_by_forget"] },
    ]);
  });
});

describe("the step text of a job", slow, () => {
  it("keeps and shows no Contact Detail value and no secret", async () => {
    const userId = 1_336_021;
    const ownerId = await ownerWhoWrote(userId);
    const phone = "+48 555 010 203";
    scriptModel([
      {
        callTool: contactDetailsToolName,
        input: { action: "set", name: "phone", value: phone },
      },
      { say: "I saved your phone" },
    ]);
    await say(userId, `My phone is ${phone}`, fakeTelegram.sent.length);
    const leak = `Call ${phone} with ${env.OPERATOR_TOKEN}`;
    scriptJobModel([
      {
        callTool: notesToolName,
        input: { op: "search", query: "flat" },
        thinking: leak,
        text: leak,
      },
      finishJob(jobResult),
    ]);
    await startsAJob(userId, `Find ${brief}`);
    await jobIsReported();

    const stored = await everyStoreText(ownerId);
    const shown = JSON.stringify(await openedJobRunsOf(ownerId));
    const traces = stored
      .filter((row) => /^(?:turn_traces|trace_)/u.test(row))
      .join("\n");

    for (const text of [traces, shown]) {
      expect(text).toContain(contactDetailMark);
      expect(text).toContain(redactedMark);
      expect(text).not.toContain(phone);
      expect(text).not.toContain(env.OPERATOR_TOKEN);
    }
  });
});
