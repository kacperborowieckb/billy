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
