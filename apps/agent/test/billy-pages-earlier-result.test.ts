import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { saveJobFileToolName } from "../src/background-job/save-job-file-tool.ts";
import { readFileToolName } from "../src/file/file-tool-names.ts";
import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import { pageCards } from "./billy-page-flow.ts";
import {
  foundLink,
  makesResearchPage,
  oldFlats,
  pageOfJob,
  searches,
  shownResult,
  startsJob,
  tapUpdate,
} from "./billy-page-research-flow.ts";
import { ownerWithCalendar } from "./billy-page-service-flow.ts";
import {
  fakeJobModel,
  resetJobModel,
  scriptJobModel,
} from "./fake-job-model.ts";
import type { ScriptedJobStep } from "./fake-job-model.ts";
import { resetFakes } from "./fakes.ts";
import { rowsOf } from "./forget-test-agent.ts";
import { finishJob, jobsOf, sentTexts, waitFor } from "./job-start-flow.ts";
import { mcpCallOf } from "./mcp-approval-flow.ts";
import { countOf } from "./routine-flow.ts";
import { addOwner } from "./telegram-requests.ts";

const findRequest = "Find me flats near the park";

const compareRequest = "compare the flats that you found";

const list = `Flat by the park, 2800 zł, ${foundLink}`;

const readsCalendar = mcpCallOf(testMcpCatalogId, "list_events", {
  startTime: "2027-03-22T00:00:00",
  endTime: "2027-04-22T00:00:00",
});

const jobPrompts = () =>
  fakeJobModel.doGenerateCalls.map(({ prompt }) => JSON.stringify(prompt));

const listsSent = () => sentTexts().filter((text) => text === list).length;

const resultFileAfter = async (
  { userId, ownerId }: { readonly userId: number; readonly ownerId: string },
  steps: readonly ScriptedJobStep[],
  request = findRequest
) => {
  const sentBefore = listsSent();
  await startsJob(userId, [...steps, finishJob(list)], request);
  await waitFor(() => expect(listsSent()).toBe(sentBefore + 1));
  const [file] = await rowsOf<{ file_id: string }>(
    ownerId,
    "SELECT file_id FROM files WHERE source_event_id LIKE '%:result' ORDER BY rowid DESC LIMIT 1"
  );
  return file?.file_id ?? "";
};

const reads = (fileId: string): ScriptedJobStep => ({
  callTool: readFileToolName,
  input: { fileId },
});

beforeEach(() => {
  resetFakes();
  resetJobModel();
});

afterEach(resetJobModel);

describe(
  "a job about the result of an earlier job",
  { timeout: 60_000 },
  () => {
    it("gets the File of the result, keeps its links, and can still search the web with no card", async () => {
      const userId = 1_173_301;
      const ownerId = await addOwner(userId);
      const fileId = await resultFileAfter({ userId, ownerId }, [searches]);
      const before = jobPrompts().length;

      await startsJob(
        userId,
        [
          reads(fileId),
          makesResearchPage(),
          searches,
          finishJob("The page compares them."),
        ],
        compareRequest
      );
      await waitFor(() => expect(pageCards()).toHaveLength(1));

      const [first = "", ...later] = jobPrompts().slice(before);
      expect(first).toContain(`File ${fileId}: Result of a Background Job`);
      expect(first).toContain(findRequest);
      expect(first).not.toContain(foundLink);
      expect(later.at(-1)).toContain("https://found.example/2");
      expect(await countOf(ownerId, "pending_approvals")).toBe(0);
      expect(await jobsOf(ownerId)).toMatchObject([
        { status: "done" },
        { status: "done", may_hold_private_text: 0 },
      ]);
    });

    it("gets the File that it read again at an Update of its page, and no other one", async () => {
      const userId = 1_173_302;
      const ownerId = await addOwner(userId);
      const unreadFileId = await resultFileAfter({ userId, ownerId }, [
        searches,
      ]);
      const fileId = await resultFileAfter({ userId, ownerId }, [searches]);
      await startsJob(
        userId,
        [reads(fileId), makesResearchPage(), finishJob("Here it is.")],
        compareRequest
      );
      await waitFor(() => expect(pageCards()).toHaveLength(1));
      expect(jobPrompts().at(-1)).toContain(`File ${unreadFileId}:`);
      const before = jobPrompts().length;
      const pageId =
        new URL(
          pageCards().at(-1)?.buttons?.[0]?.web_app?.url ?? ""
        ).searchParams.get("page") ?? "";
      scriptJobModel([finishJob("Nothing new.")]);

      await tapUpdate(userId, pageId);

      await waitFor(() =>
        expect(jobPrompts().slice(before).join("")).toContain(`File ${fileId}:`)
      );
      expect(jobPrompts().slice(before).join("")).not.toContain(unreadFileId);
      const { data } = await shownResult(userId, pageId);
      expect(data).toEqual(oldFlats);
    });

    it("does not trust the links of a result that can hold private text", async () => {
      const userId = 1_173_303;
      const { ownerId } = await ownerWithCalendar(userId);
      const fileId = await resultFileAfter({ userId, ownerId }, [
        searches,
        readsCalendar,
      ]);

      await startsJob(
        userId,
        [reads(fileId), makesResearchPage(), finishJob("No page.")],
        compareRequest
      );
      await waitFor(() => expect(sentTexts()).toContain("No page."));

      expect(await countOf(ownerId, "billy_pages")).toBe(0);
      const jobs = await jobsOf(ownerId);
      expect(jobs.at(-1)).toMatchObject({
        may_hold_private_text: 1,
      });
    });

    it("marks the links of a job as Untrusted Content, also in a File that the job saved before it searched", async () => {
      const userId = 1_173_305;
      const ownerId = await addOwner(userId);
      await resultFileAfter({ userId, ownerId }, [
        { callTool: saveJobFileToolName, input: { text: "The plan." } },
        searches,
      ]);
      const [saved] = await rowsOf<{ file_id: string; trust_level: string }>(
        ownerId,
        "SELECT file_id, trust_level FROM files WHERE source_event_id NOT LIKE '%:result'"
      );
      expect(saved).toMatchObject({ trust_level: "owner" });

      await startsJob(
        userId,
        [reads(saved?.file_id ?? ""), finishJob("I read the plan.")],
        compareRequest
      );
      await waitFor(() => expect(sentTexts()).toContain("I read the plan."));

      expect(jobPrompts().at(-1)).toContain(foundLink);
      const jobs = await jobsOf(ownerId);
      expect(jobs.at(-1)).toMatchObject({ trust_level: "untrusted" });
    });

    it("does not mark the links of a job that read no outside text", async () => {
      const userId = 1_173_306;
      const ownerId = await addOwner(userId);
      const fileId = await resultFileAfter(
        { userId, ownerId },
        [],
        `Look at ${foundLink}`
      );

      await startsJob(
        userId,
        [reads(fileId), finishJob("I read the list.")],
        compareRequest
      );
      await waitFor(() => expect(sentTexts()).toContain("I read the list."));

      expect(jobPrompts().at(-1)).toContain(`"links":"${foundLink}"`);

      const jobs = await jobsOf(ownerId);
      expect(jobs).toMatchObject([
        { trust_level: "owner" },
        { trust_level: "owner" },
      ]);
    });

    it("lists no result for the first request", async () => {
      const userId = 1_173_304;
      await addOwner(userId);

      await pageOfJob(userId);

      expect(jobPrompts().join("")).not.toContain(
        "Results that your earlier jobs gave"
      );
    });
  }
);
