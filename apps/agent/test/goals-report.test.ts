import { env } from "cloudflare:test";
import { DateTime, Schema } from "effect";
import { describe, expect, it } from "vitest";

import { goalsReportSeedOf } from "../control/goals-report-seed.ts";
import { insertOf, seededOwnerText } from "../control/seed-rows.ts";
import { OwnerListSchema } from "../src/edge/operator-contract.ts";
import { GoalsReportSchema } from "../src/goals-report/goals-report-schema.ts";
import { sqlIn } from "./routine-flow.ts";
import { addOwner, sendToEdge } from "./telegram-requests.ts";

const release = DateTime.makeUnsafe("2026-10-05T00:00:00.000Z");

const operatorGet = (path: string, token: string | null = env.OPERATOR_TOKEN) =>
  sendToEdge(
    new Request(`https://agent.test${path}`, {
      headers: token === null ? {} : { Authorization: `Bearer ${token}` },
    })
  );

const reportPath = (query: Record<string, string>) =>
  `/operator/goals-report?${new URLSearchParams(query).toString()}`;

const reportOf = async (ownerId: string, releaseTime: DateTime.Utc) => {
  const response = await operatorGet(
    reportPath({ ownerId, release: DateTime.formatIso(releaseTime) })
  );
  const body = await response.text();
  expect(response.status, body).toBe(200);
  return {
    body,
    report: Schema.decodeUnknownSync(Schema.fromJsonString(GoalsReportSchema))(
      body
    ),
  };
};

const seed = async (ownerId: string, releaseTime: DateTime.Utc) => {
  const { report } = await reportOf(ownerId, releaseTime);
  expect(report.firstOwnerMessageAt).toBeNull();
  await Promise.all(
    goalsReportSeedOf({ ownerId, release: releaseTime }).map((row) => {
      const { statement, bindings } = insertOf(row);
      return sqlIn(ownerId, statement, ...bindings);
    })
  );
};

describe("the goals report Operator route", () => {
  it("counts the requests of each week, and says that the drop is met", async () => {
    const ownerId = await addOwner(7801);
    await seed(ownerId, release);

    const { report } = await reportOf(ownerId, release);

    expect(
      report.weeks.map(({ week, requests, answers, ended }) => ({
        week,
        requests,
        answers,
        ended,
      }))
    ).toStrictEqual([
      { week: -2, requests: 6, answers: 0, ended: true },
      { week: -1, requests: 4, answers: 1, ended: true },
      { week: 1, requests: 3, answers: 1, ended: true },
      { week: 2, requests: 4, answers: 1, ended: true },
      { week: 3, requests: 3, answers: 1, ended: true },
      { week: 4, requests: 4, answers: 0, ended: true },
    ]);
    expect(report.comparison).toStrictEqual({
      requestsPerWeekBefore: 5,
      requestsPerWeekAfter: 3.5,
      dropPercent: 30,
      result: "met",
    });
  });

  it("keeps the share of useful goal messages apart from the Goal Help in Briefs", async () => {
    const ownerId = await addOwner(7802);
    await seed(ownerId, release);

    const { report, body } = await reportOf(ownerId, release);

    expect(report.goalMessages).toStrictEqual({
      sent: 5,
      useful: 2,
      notUseful: 1,
      unclear: 1,
      notLabelled: 1,
      usefulPercent: 50,
    });
    expect(report.helpInBriefs).toStrictEqual({
      briefs: 2,
      results: 3,
      questions: 1,
      webSearchQuestions: 1,
      suggestedWatches: 1,
      accepted: 2,
      declined: 1,
      notAnswered: 3,
    });
    expect(body).not.toContain(seededOwnerText);
  });

  it("counts a result with no answer as not used, and a tap or a useful label as used", async () => {
    const ownerId = await addOwner(7807);
    await seed(ownerId, release);

    const { report } = await reportOf(ownerId, release);

    expect(report.selfStartedHelp).toStrictEqual({
      byKind: [
        {
          kind: "research",
          told: 3,
          used: 2,
          usedPercent: 66.7,
          useful: 2,
          notUseful: 1,
          unclear: 0,
          notLabelled: 0,
          ownMessages: 1,
        },
        {
          kind: "draft",
          told: 1,
          used: 0,
          usedPercent: 0,
          useful: 0,
          notUseful: 0,
          unclear: 1,
          notLabelled: 0,
          ownMessages: 0,
        },
        {
          kind: "watch",
          told: 1,
          used: 1,
          usedPercent: 100,
          useful: 0,
          notUseful: 0,
          unclear: 0,
          notLabelled: 1,
          ownMessages: 0,
        },
      ],
      all: {
        told: 5,
        used: 3,
        usedPercent: 60,
        useful: 2,
        notUseful: 1,
        unclear: 1,
        notLabelled: 1,
        ownMessages: 1,
      },
      result: "met",
    });
  });

  it("compares the Proactive Messages a day before and after the release", async () => {
    const ownerId = await addOwner(7808);
    await seed(ownerId, release);

    const { report } = await reportOf(ownerId, release);

    expect(report.messagesADay).toStrictEqual({
      sentBefore: 1,
      sentAfter: 8,
      daysAfter: 28,
      perDayBefore: 0.07,
      perDayAfter: 0.29,
      result: "not_met",
    });
  });

  it("gives the cost a day of each kind of work that Billy starts, with no chat cost", async () => {
    const ownerId = await addOwner(7803);
    await seed(ownerId, release);

    const { report } = await reportOf(ownerId, release);
    const { cost } = report;

    expect(
      cost.byWork.map(({ work, modelCalls, totalUsd }) => ({
        work,
        modelCalls,
        totalUsd,
      }))
    ).toStrictEqual([
      { work: "quiet_looks", modelCalls: 1, totalUsd: 0.257 },
      { work: "goal_jobs", modelCalls: 1, totalUsd: 0.057 },
      { work: "reminder_checks", modelCalls: 1, totalUsd: 0.02 },
      { work: "goal_plans", modelCalls: 1, totalUsd: 0.01 },
      { work: "briefs", modelCalls: 2, totalUsd: 0.19 },
      { work: "follow_ups_and_coaching", modelCalls: 1, totalUsd: 0.088 },
      { work: "night_review", modelCalls: 2, totalUsd: 0.025 },
    ]);
    expect(cost).toMatchObject({
      days: 28,
      budgetUsd: 0.5,
      daysAtBudget: 1,
      all: {
        modelCalls: 9,
        inputTokens: 106_700,
        cachedInputTokens: 6000,
        outputTokens: 2410,
        totalUsd: 0.647,
        averageUsdPerDay: 0.023107,
        highestUsdPerDay: 0.5,
      },
    });
  });

  it("gives no verdict before the 28 days end, or when the Owner is newer than the baseline", async () => {
    const recent = DateTime.startOf(
      DateTime.subtract(DateTime.nowUnsafe(), { days: 10 }),
      "day"
    );
    const ownerId = await addOwner(7804);
    await seed(ownerId, recent);

    const early = await reportOf(ownerId, recent);
    const incomplete = await reportOf(
      ownerId,
      DateTime.subtract(recent, { days: 40 })
    );

    expect(early.report.comparison).toStrictEqual({
      requestsPerWeekBefore: 5,
      requestsPerWeekAfter: 3,
      dropPercent: null,
      result: "too_early",
    });
    expect(incomplete.report.comparison.result).toBe("baseline_incomplete");
    expect(early.report.messagesADay.result).toBe("too_early");
    expect(early.report.selfStartedHelp.result).toBe("too_early");
    expect(incomplete.report.messagesADay.result).toBe("baseline_incomplete");
    expect(incomplete.report.selfStartedHelp.result).toBe("no_results");
  });

  it("refuses a request without the Operator token, with no release, and for an unknown Owner", async () => {
    const ownerId = await addOwner(7805);
    const good = { ownerId, release: "2026-12-20" };

    const withoutToken = await operatorGet(reportPath(good), null);
    const withoutRelease = await operatorGet(reportPath({ ownerId }));
    const unknownOwner = await operatorGet(
      reportPath({ ...good, ownerId: "no-such-owner" })
    );

    expect([
      withoutToken.status,
      withoutRelease.status,
      unknownOwner.status,
    ]).toStrictEqual([401, 400, 404]);
  });
});

describe("the Owner list Operator route", () => {
  it("gives the id and the status of each Owner, and refuses a request without the token", async () => {
    const ownerId = await addOwner(7806);

    const refused = await operatorGet("/operator/owners", null);
    const response = await operatorGet("/operator/owners");
    const { owners } = Schema.decodeUnknownSync(
      Schema.fromJsonString(OwnerListSchema)
    )(await response.text());

    expect(refused.status).toBe(401);
    expect(owners).toContainEqual({ ownerId, status: "active" });
  });
});
