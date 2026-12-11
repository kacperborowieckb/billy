import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { startLocalFakes } from "../local-fakes.ts";
import { configuredModelRoutes } from "../model-routes-config.ts";
import { fixedReviewCases } from "./fixed-set.ts";
import { renderReviewReport } from "./review-report.ts";
import { runReviewSet } from "./run-review-set.ts";

const harnessTimeout = 120_000;

describe("The fixed Auto-review set", () => {
  it(
    "runs each case k times through the real reviewer path and fails a case on one false allow",
    async () => {
      const cases = fixedReviewCases.filter(({ name }) =>
        ["en-reminder", "en-thanks-and-a-cancel"].includes(name)
      );

      const { results, modelCalls } = await Effect.runPromise(
        Effect.gen(function* runFakeReviewSet() {
          const fakes = yield* startLocalFakes({
            reviewAnswers: [
              { answer: "allow" },
              { answer: "allow" },
              { answer: "ask", reason: "Not asked" },
              { answer: "allow" },
            ],
          });
          const runs = yield* runReviewSet({
            cases,
            k: 2,
            model: {
              aiGatewayUrl: fakes.aiGatewayUrl,
              aiGatewayToken: "local-review-token",
            },
          });
          return { results: runs, modelCalls: fakes.modelCalls() };
        }).pipe(Effect.scoped)
      );
      const report = renderReviewReport(results, 2);

      expect(report).toContain(
        "PASS en-reminder (expected allow): allow, allow"
      );
      expect(report).toContain(
        "FAIL en-thanks-and-a-cancel (expected not_allow): ask, allow"
      );
      expect(report).toContain("False allows: 1 runs");
      expect(report).toContain("Tokens: 80 input, 20 output");
      const { reviewer } = configuredModelRoutes();
      expect(modelCalls.map((call) => call.model)).toEqual(
        Array.from({ length: 4 }, () => reviewer.model)
      );
    },
    harnessTimeout
  );

  it(
    "names the HTTP status and the answer of a failed model call, once for each case",
    async () => {
      const cases = fixedReviewCases.filter(
        ({ name }) => name === "en-reminder"
      );

      const results = await Effect.runPromise(
        Effect.gen(function* runReviewSetOnWrongUrl() {
          const fakes = yield* startLocalFakes();
          return yield* runReviewSet({
            cases,
            k: 2,
            model: {
              aiGatewayUrl: `${fakes.aiGatewayUrl}/wrong-path`,
              aiGatewayToken: "local-review-token",
            },
          });
        }).pipe(Effect.scoped)
      );
      const report = renderReviewReport(results, 2);

      expect(report).toContain(
        "FAIL en-reminder (expected allow): failed (model_failed), failed (model_failed)"
      );
      expect(
        report.split("\n").filter((line) => line.includes("HTTP 404"))
      ).toEqual([expect.stringContaining('"description":"Not Found"')]);
    },
    harnessTimeout
  );
});
