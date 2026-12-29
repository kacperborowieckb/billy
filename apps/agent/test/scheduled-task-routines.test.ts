import { beforeEach, describe, expect, it, vi } from "vitest";

import { markUntrustedContent } from "../src/notes/note.ts";
import { routinesToolName } from "../src/routine/routine-tool-names.ts";
import { fakeModel, fakeTelegram, resetFakes, scriptModel } from "./fakes.ts";
import { agentOf } from "./mcp-approval-flow.ts";
import {
  localClockMinutesAgo,
  longWait,
  ownerInWarsaw,
  routineIdNamed,
  routineName,
  setUpRoutine,
  sqlIn,
} from "./routine-flow.ts";
import { seedDueScheduledTask } from "./scheduled-task-seed.ts";

beforeEach(() => {
  resetFakes();
});

const ownerWithLaterCheckIn = async (userId: number) => {
  const ownerId = await ownerInWarsaw(userId);
  await setUpRoutine(userId, {
    name: routineName,
    checkInTime: localClockMinutesAgo(-60),
  });
  return { ownerId, routineId: await routineIdNamed(ownerId, routineName) };
};

const runScheduledTaskThatReads = async (
  ownerId: string,
  routineId: string
) => {
  const sentBefore = fakeTelegram.sent.length;
  scriptModel([
    { callTool: routinesToolName, input: { op: "list" } },
    { callTool: routinesToolName, input: { op: "describe", routineId } },
    { say: "Your week so far." },
  ]);
  await seedDueScheduledTask(ownerId, "Tell me how my habits went");
  const agent = await agentOf(ownerId);
  await agent.fireDueSchedules();
  await vi.waitFor(
    () => expect(fakeTelegram.sent.length).toBeGreaterThan(sentBefore),
    longWait
  );
};

const routinesResultsOfLastCall = () =>
  (fakeModel.doGenerateCalls.at(-1)?.prompt ?? [])
    .flatMap((message) => (message.role === "tool" ? message.content : []))
    .flatMap((part) =>
      part.type === "tool-result" && part.toolName === routinesToolName
        ? [JSON.stringify(part.output)]
        : []
    );

describe("the routines tool in a Scheduled Task Turn", () => {
  it("marks the weekly target of an untrusted Routine as Untrusted Content when it names a field", async () => {
    const userId = 88_102;
    const { ownerId, routineId } = await ownerWithLaterCheckIn(userId);
    await sqlIn(
      ownerId,
      "UPDATE routine_versions SET manifest = json_set(manifest, '$.target', json(?)) WHERE routine_id = ?",
      JSON.stringify({
        perWeek: 3,
        field: "done",
        effectiveFrom: "2026-01-05",
      }),
      routineId
    );
    await sqlIn(
      ownerId,
      "UPDATE routines SET trust_level = 'untrusted' WHERE routine_id = ?",
      routineId
    );

    await runScheduledTaskThatReads(ownerId, routineId);

    const [listed] = routinesResultsOfLastCall();
    expect(listed).toContain(
      JSON.stringify({
        weeklyTarget: markUntrustedContent("3 done a week"),
      }).slice(1, -1)
    );
  });
});
