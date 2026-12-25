import { env } from "cloudflare:test";
import { DateTime, Schema } from "effect";
import { beforeEach, describe, expect, it } from "vitest";

import { GoalsReportSchema } from "../src/goals-report/goals-report-schema.ts";
import { settingsToolName } from "../src/settings/settings-names.ts";
import { useFakeClock } from "./fake-clock.ts";
import { execute } from "./forget-test-agent.ts";
import {
  brings,
  daysPass,
  look,
  otherTopic,
  ownerWithGoal,
  picks,
  planRow,
} from "./goal-looks.ts";
import { brief, says, startMorning } from "./nights-and-briefs.ts";
import { sendToEdge } from "./telegram-requests.ts";

const ownerWords = "a plan with private words";

const waitingResultsOf = async (ownerId: string) => {
  const query = new URLSearchParams({
    ownerId,
    release: DateTime.formatIso(
      DateTime.subtract(DateTime.nowUnsafe(), { days: 60 })
    ),
  });
  const response = await sendToEdge(
    new Request(`https://agent.test/operator/goals-report?${query}`, {
      headers: { Authorization: `Bearer ${env.OPERATOR_TOKEN}` },
    })
  );
  const body = await response.text();
  expect(response.status, body).toBe(200);
  expect(body).not.toContain(ownerWords);
  return Schema.decodeUnknownSync(Schema.fromJsonString(GoalsReportSchema))(
    body
  ).waitingResults;
};

const waysOf = async (ownerId: string) => {
  const results = await waitingResultsOf(ownerId);
  return results.map(({ way }) => way);
};

const ownerWithUntoldResult = async (userId: number) => {
  const ownerId = await ownerWithGoal(userId);
  await look(ownerId, "first", [
    picks(),
    otherTopic,
    brings(ownerWords, { urgent: false }),
  ]);
  return ownerId;
};

const setting = (userId: number, input: Record<string, unknown>) =>
  says(userId, "change it", [
    { callTool: settingsToolName, input },
    { say: "Ok." },
  ]);

useFakeClock();

beforeEach(startMorning);

describe(
  "the finished results that wait in the goals report",
  { timeout: 60_000 },
  () => {
    it("lists a result only after one day, with its way to the Owner", async () => {
      const userId = 123_201;
      const ownerId = await ownerWithUntoldResult(userId);
      expect(await waysOf(ownerId)).toEqual([]);

      await daysPass(ownerId, 2);
      expect(await waysOf(ownerId)).toEqual(["brief"]);

      await setting(userId, { op: "brief", brief: "off" });
      expect(await waysOf(ownerId)).toEqual(["quiet_look"]);

      await setting(userId, { op: "own_work", ownWork: "paused" });
      expect(await waysOf(ownerId)).toEqual(["paused"]);
      await setting(userId, { op: "own_work", ownWork: "on" });

      const plan = await planRow(ownerId);
      await setting(userId, {
        op: "mutes",
        action: "mute",
        goalPlanIds: [plan?.goal_plan_id],
      });
      expect(await waysOf(ownerId)).toEqual(["muted"]);
    });

    it("says that a result has no way when the Brief and the Quiet Looks are off", async () => {
      const userId = 123_202;
      const ownerId = await ownerWithUntoldResult(userId);
      await setting(userId, { op: "brief", brief: "off" });
      await execute(ownerId, [
        "UPDATE schedules SET state = 'cancelled' WHERE action = 'quiet_look'",
      ]);
      await daysPass(ownerId, 2);

      expect(await waysOf(ownerId)).toEqual(["none"]);
    });

    it("lists no result that the Owner got", async () => {
      const ownerId = await ownerWithUntoldResult(123_203);
      await brief(ownerId);
      await daysPass(ownerId, 2);

      expect(await waysOf(ownerId)).toEqual([]);
    });
  }
);
