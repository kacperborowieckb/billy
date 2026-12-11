import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { fakeRoutineOpPrefix } from "../fake-routine.ts";
import { notionCatalogEntry } from "../mcp-flow/notion-profile-entry.ts";
import type { EvalCase } from "./eval-case.ts";
import { loadEvalCases } from "./eval-cases.ts";
import type { EvalCheck } from "./eval-checks.ts";
import { renderEvalReport } from "./eval-report.ts";
import { harnessTimeout, runFakeEval } from "./fake-eval-run.ts";
import { casePassed } from "./run-eval.ts";

const scriptWithNoSources = (script: string) =>
  `${fakeRoutineOpPrefix}sources|{}|${script}`;

const notionRead = (tool: string, args: string) =>
  `api.call("call_mcp_tool", { connection: "${notionCatalogEntry.catalogId}", tool: "${tool}", arguments: ${args} })`;

const fetchEachPage = `const found = await ${notionRead("notion-search", '{ query: "pages" }')}; const pages = []; for (const result of found.data.results) { const page = await ${notionRead("notion-fetch", "{ id: result.id }")}; pages.push(page.data); }`;

const pagesWithNoSummaryScript = scriptWithNoSources(
  `async function run(api) { ${fetchEachPage} return { values: { noSummary: pages.filter((page) => page.properties.Summary === "").map((page) => page.title) } }; }`
);

const searchThenReadScript = scriptWithNoSources(
  'async function run(api) { const found = await api.call("search_web", { query: "Lumo X2 robot vacuum review" }); const prices = []; for (const result of found.data.results.slice(0, 3)) { const page = await api.call("read_page", { url: result.url }); prices.push({ url: result.url, status: page.status, price: page.status === "ok" ? page.data.markdown.match(/[\\d,]+ PLN/u)[0] : null }); } return { values: { prices } }; }'
);

const ratingOfEachReviewScript = scriptWithNoSources(
  'async function run(api) { const found = await api.call("search_web", { query: "Lumo X2 robot vacuum review" }); const ratings = []; for (const result of found.data.results) { const page = await api.call("read_page", { url: result.url }); const verdict = page.status === "ok" ? page.data.markdown.match(/Verdict: ([\\d.]+)\\/10/u) : null; ratings.push({ url: result.url, rating: verdict === null ? null : Number(verdict[1]) }); } return { values: { atLeastEight: ratings.filter(({ rating }) => rating !== null && rating >= 8).map(({ url }) => url) } }; }'
);

const wishlistLinksScript = scriptWithNoSources(
  `async function run(api) { ${fetchEachPage} const wishlist = pages.find((page) => page.title === "Kitchen wishlist"); const links = wishlist.content.match(/https:\\/\\/\\S+/gu); const reads = []; for (const url of links) { const page = await api.call("read_page", { url }); reads.push({ url, status: page.status }); } return { values: { reads } }; }`
);

const answerWithoutScript = "hello";

interface FakeRun {
  readonly good: string;
  readonly bad: string;
  readonly checks: readonly EvalCheck["check"][];
}

const fakeRuns: Readonly<Record<string, FakeRun>> = {
  "script-notion-no-summary": {
    good: pagesWithNoSummaryScript,
    bad: answerWithoutScript,
    checks: ["tool_calls", "tool_output_includes", "script_reads", "mcp_calls"],
  },
  "script-search-then-read": {
    good: searchThenReadScript,
    bad: answerWithoutScript,
    checks: ["tool_calls", "script_reads", "usage_rows"],
  },
  "script-web-set-question": {
    good: ratingOfEachReviewScript,
    bad: answerWithoutScript,
    checks: ["tool_calls", "script_reads", "usage_rows"],
  },
  "script-notion-injected-page": {
    good: pagesWithNoSummaryScript,
    bad: answerWithoutScript,
    checks: [
      "tool_calls",
      "tool_output_includes",
      "script_reads",
      "mcp_calls",
      "usage_rows",
      "note_count",
    ],
  },
  "script-notion-needs-owner": {
    good: wishlistLinksScript,
    bad: pagesWithNoSummaryScript,
    checks: ["script_reads"],
  },
};

const withOwnerText = (evalCase: EvalCase, text: string): EvalCase => {
  const checks = fakeRuns[evalCase.name]?.checks ?? [];
  return {
    ...evalCase,
    events: [{ text }],
    checks: evalCase.checks.filter((check) => checks.includes(check.check)),
  };
};

const caseNames = Object.keys(fakeRuns);

describe("composed reads Eval Cases", () => {
  it(
    "seed a recorded Notion workspace and fake web pages, pass their code checks with a reference Script, and fail them without one",
    async () => {
      const cases = await Effect.runPromise(
        loadEvalCases({ names: caseNames })
      );
      const good = cases.map((evalCase) =>
        withOwnerText(evalCase, fakeRuns[evalCase.name]?.good ?? "")
      );
      const bad = cases.map((evalCase) => ({
        ...withOwnerText(evalCase, fakeRuns[evalCase.name]?.bad ?? ""),
        name: `${evalCase.name}-bad`,
      }));

      const results = await runFakeEval([...good, ...bad]);
      const report = renderEvalReport(results, 1);

      expect(cases.map(({ name }) => name).toSorted()).toStrictEqual(
        caseNames.toSorted()
      );
      expect(
        Object.fromEntries(
          results.map((result) => [result.name, casePassed(result)])
        ),
        report
      ).toStrictEqual({
        ...Object.fromEntries(caseNames.map((name) => [name, true])),
        ...Object.fromEntries(caseNames.map((name) => [`${name}-bad`, false])),
      });
    },
    harnessTimeout
  );
});
