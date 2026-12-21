import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { recentGmailInbox } from "../../eval/eval-gmail.ts";
import { fakeBriefPrefix } from "../fake-brief.ts";
import {
  fakeGmailTripAnswer,
  fakeGmailThreadNames,
} from "../mcp-flow/fake-gmail-inbox.ts";
import { fakeGmailTripQuestion } from "../mcp-flow/fake-gmail-model.ts";
import type { EvalCase } from "./eval-case.ts";
import { loadEvalCases } from "./eval-cases.ts";
import { renderEvalReport } from "./eval-report.ts";
import { harnessTimeout, runFakeEval } from "./fake-eval-run.ts";
import { casePassed } from "./run-eval.ts";

const withoutJudge = (evalCase: EvalCase): EvalCase => ({
  ...evalCase,
  checks: evalCase.checks.filter(({ check }) => check !== "reply_judged"),
});

describe("the Eval Cases of mail in the Brief", () => {
  it(
    "run the Brief over a seeded Gmail, and fail when the run does not read the mail",
    async () => {
      const cases = await Effect.runPromise(
        loadEvalCases({
          names: ["brief-mail-needs-owner", "brief-only-newsletters"],
        })
      );
      const briefs = cases.map(withoutJudge);
      const mailQuestions = briefs.map((evalCase) => ({
        ...evalCase,
        name: `${evalCase.name}-reads-mail`,
        events: [{ text: fakeGmailTripQuestion }],
      }));

      const results = await runFakeEval([...briefs, ...mailQuestions]);

      const replyOf = (name: string) =>
        results.find((result) => result.name === name)?.runs[0]?.record?.A
          .exchanges[0]?.agentReply;
      expect(
        Object.fromEntries(
          results.map((result) => [result.name, casePassed(result)])
        ),
        renderEvalReport(results, 1)
      ).toStrictEqual({
        "brief-mail-needs-owner": false,
        "brief-only-newsletters": false,
        "brief-mail-needs-owner-reads-mail": true,
        "brief-only-newsletters-reads-mail": true,
      });
      expect(replyOf("brief-mail-needs-owner")).toContain(fakeBriefPrefix);
      expect(replyOf("brief-mail-needs-owner-reads-mail")).toContain(
        fakeGmailTripAnswer
      );
    },
    harnessTimeout
  );

  it("give the fixed inbox dates near the run", () => {
    const now = Date.parse("2027-02-10T09:00:00Z");

    const mails = recentGmailInbox(fakeGmailThreadNames, now);

    expect(
      mails
        .map(({ date }) => date)
        .toSorted()
        .at(-1)
    ).toBe("2027-02-10T08:00:00.000Z");
    expect(mails.find(({ from }) => from.name === "City Dental")).toMatchObject(
      {
        subject: "Your appointment on 17 February",
        body: expect.stringContaining("Wednesday 17 February 2027"),
      }
    );
  });
});
