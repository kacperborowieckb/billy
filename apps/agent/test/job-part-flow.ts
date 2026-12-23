import { env, runInDurableObject } from "cloudflare:test";
import { Effect } from "effect";
import { expect } from "vitest";

import { textResult } from "../control/fake-mcp-options.ts";
import { calendarCatalogEntry } from "../control/mcp-flow/calendar-profile-entry.ts";
import { fakeCalendarTools } from "../control/mcp-flow/fake-calendar-tools.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import type { PartResult } from "../src/job-part/part-result.ts";
import {
  finishPartToolName,
  startPartToolName,
} from "../src/job-part/part-values.ts";
import { Profile } from "../src/profile/profile.ts";
import { searchWebToolName } from "../src/web-search/web-search-names.ts";
import { jobTurnCalls, partCallsOf } from "./fake-job-model.ts";
import type { ScriptedJobStep } from "./fake-job-model.ts";
import { fakeOwnerBrowser } from "./fake-owner-browser.ts";
import {
  fakeBrowser,
  fakeMcpServer,
  fakeTelegram,
  fakeTelegramMessageIdAt,
  fakeWebSearch,
  scriptModel,
} from "./fakes.ts";
import { agentOf, rowsOf } from "./forget-test-agent.ts";
import { handsOver, ownerWhoWrote, waitFor } from "./job-start-flow.ts";
import { jobRowAt, jobRowsOf } from "./job-wait-flow.ts";
import { approvalsOf, mcpCallOf, press, say } from "./mcp-approval-flow.ts";

export const startsPart = (brief: string): ScriptedJobStep => ({
  callTool: startPartToolName,
  input: { brief },
});

export const searchesWeb = (query: string): ScriptedJobStep => ({
  callTool: searchWebToolName,
  input: { query },
});

export const finishPart = (
  result: string,
  links: readonly string[] = []
): ScriptedJobStep => ({
  callTool: finishPartToolName,
  input: { result, links },
});

export interface PartRow extends Record<string, SqlStorageValue> {
  job_id: string;
  part_number: number;
  brief: string;
  status: string;
  result: string | null;
}

export const partRowsOf = (ownerId: string) =>
  rowsOf<PartRow>(
    ownerId,
    "SELECT * FROM background_job_parts ORDER BY job_id, part_number"
  );

export const resultOf = ({ result }: PartRow) =>
  result === null ? undefined : (JSON.parse(result) as PartResult);

export const webCalls = () => ({
  queries: fakeWebSearch.queries.map(({ query }) => query),
  pages: fakeBrowser.reads.length,
  browsers: fakeOwnerBrowser.starts,
});

export const noWebCall = { queries: [], pages: 0, browsers: 0 };

export const calendarEventTitle = "Oncology visit at Bródno";

export const ownerWithCalendar = async (userId: number) => {
  const ownerId = await ownerWhoWrote(userId);
  fakeMcpServer.useTools(fakeCalendarTools);
  fakeMcpServer.answerWith((name) =>
    name === "list_events"
      ? textResult(
          JSON.stringify({
            events: [{ id: "e1", summary: calendarEventTitle }],
          })
        )
      : undefined
  );
  await env.MCP_HUB.getByName(ownerId).addConnection(
    calendarCatalogEntry.catalogId,
    defaultBehaviorConfig.mcpConnectTimeoutMillis
  );
  return ownerId;
};

export const readsCalendar = mcpCallOf(
  calendarCatalogEntry.catalogId,
  "list_events"
);

export const pendingPartCard = (ownerId: string, brief: string) =>
  waitFor(async () => {
    const cards = await approvalsOf(ownerId);
    const card = cards.find(
      ({ state, summary }) => state === "pending" && summary.includes(brief)
    );
    if (card === undefined || card.channel_message_id === null) {
      throw new Error("The card of the Part is not there");
    }
    return card;
  });

export const partInputsOf = (brief: string) =>
  partCallsOf(brief).map(({ prompt }) => prompt);

export const jobTurnPromptAt = (index: number) =>
  JSON.stringify(jobTurnCalls().at(index)?.prompt ?? []);

export const partIsDone = (ownerId: string, brief: string) =>
  waitFor(async () => {
    const rows = await partRowsOf(ownerId);
    expect(rows.find((row) => row.brief === brief)?.status).toBe("done");
  });

const jobStartReply = "I am on it.";

export const startsAJob = async (userId: number, request: string) => {
  const sent = fakeTelegram.sent.length;
  scriptModel([handsOver, { say: jobStartReply }]);
  await say(userId, request, sent);
};

export const gate = () => {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  return { waits: { waitsFor: promise }, opens: () => resolve(undefined) };
};

export const jobIsGone = (ownerId: string, status: string) =>
  waitFor(async () => {
    const [job] = await jobRowsOf(ownerId);
    expect(job?.status).toBe(status);
    expect(await partRowsOf(ownerId)).toEqual([]);
  });

export const keepsProfileFact = async (ownerId: string, text: string) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      Profile.pipe(
        Effect.flatMap((profile) =>
          profile.add({
            kind: "fact",
            source: "owner",
            text,
            eventId: crypto.randomUUID(),
            limits: { characters: 1000, learnedStyleRules: 5 },
          })
        )
      )
    )
  );

export const stopsJob = async (userId: number, ownerId: string) => {
  const { job_id } = await jobRowAt(ownerId);
  const startReply = fakeTelegram.sent.findIndex(
    ({ body }) => body.text === jobStartReply
  );
  await press(userId, `undo:j${job_id}`, fakeTelegramMessageIdAt(startReply));
  await jobIsGone(ownerId, "stopped");
  return job_id;
};
