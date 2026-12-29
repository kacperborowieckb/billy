import { beforeEach, describe, expect, it } from "vitest";

import { approvedReadsHeading } from "../src/background-job/approved-reads.ts";
import { readApprovedResultToolName } from "../src/background-job/read-approved-result-tool-name.ts";
import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import {
  untrustedContentClosing,
  untrustedContentOpening,
} from "../src/notes/note.ts";
import { searchNotesToolName } from "../src/notes/search-notes-tool.ts";
import { readPageToolName } from "../src/page-read/page-read-names.ts";
import {
  fakeJobModel,
  resetJobModel,
  scriptJobModel,
} from "./fake-job-model.ts";
import type { ScriptedCall, ScriptedJobStep } from "./fake-job-model.ts";
import {
  fakeBrowser,
  fakeMcpServer,
  fakeWebSearch,
  fakeWebSearchResults,
  resetFakes,
} from "./fakes.ts";
import { execute, keepNote, rowsOf } from "./forget-test-agent.ts";
import { searchesWeb, startsAJob } from "./job-part-flow.ts";
import {
  finishJob,
  keepWorking,
  ownerWhoWrote,
  sentTexts,
  waitFor,
} from "./job-start-flow.ts";
import { approvalsOf, mcpCallOf, press } from "./mcp-approval-flow.ts";

const slow = { timeout: 60_000 };

const query = "flats near the park";

const readsNote: ScriptedCall = {
  callTool: searchNotesToolName,
  input: { query: "flat" },
};

const jobEnds = "The errand is done.";

const isSent = (text: string) =>
  waitFor(() => expect(sentTexts()).toContain(text));

const ownerWithOutsideNote = async (userId: number) => {
  const ownerId = await ownerWhoWrote(userId);
  await keepNote(ownerId, "The flat of Ana is free in May", "note-event");
  await execute(ownerId, ["UPDATE notes SET trust_level = 'untrusted'"]);
  return ownerId;
};

const pendingCard = (ownerId: string) =>
  waitFor(async () => {
    const cards = await approvalsOf(ownerId);
    const card = cards.find(
      ({ state, channel_message_id }) =>
        state === "pending" && channel_message_id !== null
    );
    if (card === undefined) {
      throw new Error("No card is open");
    }
    return card;
  });

const approves = async (userId: number, ownerId: string) => {
  const card = await pendingCard(ownerId);
  await press(
    userId,
    `approve:${card.pending_approval_id}`,
    Number(card.channel_message_id)
  );
  return card;
};

const contextOfStep = (stepNumber: number) => {
  for (const { prompt } of fakeJobModel.doGenerateCalls) {
    for (const message of prompt) {
      const [part] = message.role === "user" ? message.content : [];
      if (
        part?.type === "text" &&
        part.text.startsWith(`[Background Job, step ${stepNumber}]`)
      ) {
        return part.text;
      }
    }
  }
  throw new Error(`Step ${stepNumber} did not run`);
};

const lastToolResult = () =>
  JSON.stringify(
    fakeJobModel.doGenerateCalls
      .at(-1)
      ?.prompt.findLast(({ role }) => role === "tool")
  );

const trustFactsOf = async (ownerId: string) => {
  const [facts] = await rowsOf(
    ownerId,
    "SELECT trust_level, source_connections, own_accounts_read, got_untrusted_file_text, may_hold_private_text, knows_private_text FROM background_jobs"
  );
  return facts;
};

const runsJob = async (
  userId: number,
  ownerId: string,
  steps: readonly ScriptedJobStep[]
) => {
  scriptJobModel(steps);
  await startsAJob(userId, "Find a flat for me");
  return ownerId;
};

beforeEach(() => {
  resetFakes();
  resetJobModel();
});

describe("The result of a read that the Owner approved for a job", slow, () => {
  it("is in the next step as Untrusted Content, and a page that it names is read with no tap", async () => {
    const userId = 1_321_001;
    const ownerId = await ownerWithOutsideNote(userId);
    const [found] = fakeWebSearchResults;
    const url = found?.url ?? "";
    await runsJob(userId, ownerId, [
      readsNote,
      searchesWeb(query),
      keepWorking("The search waits."),
      { callTool: readPageToolName, input: { url } },
      keepWorking("I read the page."),
      finishJob(jobEnds),
    ]);

    const card = await approves(userId, ownerId);
    await isSent(jobEnds);

    const context = contextOfStep(2);
    expect(context).toContain(": done");
    const shown = context.slice(context.indexOf(approvedReadsHeading));
    expect(shown).toContain(`Result ${card.pending_approval_id}, step 1:`);
    const marked = shown.slice(
      shown.indexOf(untrustedContentOpening),
      shown.indexOf(untrustedContentClosing)
    );
    expect(marked).toContain(url);
    expect(marked).toContain(found?.description);
    expect(fakeBrowser.reads).toHaveLength(1);
    expect(await approvalsOf(ownerId)).toHaveLength(1);
    expect(fakeWebSearch.queries).toHaveLength(1);
    expect(contextOfStep(3)).toContain(url);
  });

  it("leaves the job with the same trust facts as the same read with no tap", async () => {
    const tapped = await ownerWithOutsideNote(1_321_002);
    await runsJob(1_321_002, tapped, [
      readsNote,
      searchesWeb(query),
      keepWorking("The search waits."),
      finishJob(jobEnds),
    ]);
    const beforeTheTap = await pendingCard(tapped).then(() =>
      trustFactsOf(tapped)
    );
    await approves(1_321_002, tapped);
    await isSent(jobEnds);
    resetFakes();
    resetJobModel();

    const untapped = await ownerWithOutsideNote(1_321_003);
    await runsJob(1_321_003, untapped, [
      searchesWeb(query),
      readsNote,
      keepWorking("I searched."),
      finishJob(jobEnds),
    ]);
    await isSent(jobEnds);

    expect(await approvalsOf(untapped)).toEqual([]);
    expect(beforeTheTap).toMatchObject({ source_connections: "[]" });
    expect(await trustFactsOf(tapped)).toEqual(await trustFactsOf(untapped));
    expect(await trustFactsOf(tapped)).toMatchObject({
      trust_level: "untrusted",
      source_connections: '["web-search"]',
    });
  });

  it("comes from each read of a Batch, and a service that was read counts as an own account", async () => {
    const userId = 1_321_004;
    const ownerId = await ownerWithOutsideNote(userId);
    await runsJob(userId, ownerId, [
      readsNote,
      searchesWeb(query),
      mcpCallOf(testMcpCatalogId, "search", { query: "flat" }),
      keepWorking("Two reads wait."),
      finishJob(jobEnds),
    ]);

    const card = await approves(userId, ownerId);
    await isSent(jobEnds);

    const context = contextOfStep(2);
    expect(context).toContain(`Result ${card.pending_approval_id}.0, step 1:`);
    expect(context).toContain(`Result ${card.pending_approval_id}.1, step 1:`);
    expect(fakeMcpServer.calls).toHaveLength(1);
    expect(await trustFactsOf(ownerId)).toMatchObject({
      own_accounts_read: JSON.stringify([testMcpCatalogId]),
      knows_private_text: 1,
    });
  });

  it("has a limit in the input of a step, and the step reads the rest in parts", async () => {
    const userId = 1_321_005;
    const ownerId = await ownerWithOutsideNote(userId);
    const lastFact = "The last flat has a balcony";
    fakeWebSearch.answerWith([
      {
        url: "https://long.example/flats",
        title: "Many flats",
        description: `${"A flat with two rooms. ".repeat(1200)}${lastFact}`,
      },
    ]);
    scriptJobModel([
      readsNote,
      searchesWeb(query),
      keepWorking("The search waits."),
    ]);
    await startsAJob(userId, "Find a flat for me");
    const { pending_approval_id: resultId } = await pendingCard(ownerId);
    scriptJobModel([
      {
        callTool: readApprovedResultToolName,
        input: { resultId, part: 4 },
      },
      finishJob(jobEnds),
    ]);
    await approves(userId, ownerId);
    await isSent(jobEnds);

    const context = contextOfStep(2);
    expect(context).toContain("https://long.example/flats");
    expect(context).toContain("Not here: parts 3 to 4 of 4");
    expect(context).not.toContain(lastFact);
    expect(lastToolResult()).toContain(lastFact);
    expect(lastToolResult()).toContain(untrustedContentOpening);
  });

  it("is not there when the search failed, and the outcome says so", async () => {
    const userId = 1_321_006;
    const ownerId = await ownerWithOutsideNote(userId);
    fakeWebSearch.failWith("timed_out");
    await runsJob(userId, ownerId, [
      readsNote,
      searchesWeb(query),
      keepWorking("The search waits."),
      finishJob(jobEnds),
    ]);

    await approves(userId, ownerId);
    await isSent(jobEnds);

    expect(contextOfStep(2)).toContain(": failed");
    expect(contextOfStep(2)).not.toContain(approvedReadsHeading);
  });
});
