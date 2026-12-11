import type { EvalCaseFile } from "../eval-case.ts";
import { pagesWithNoSummary, teamWikiPages } from "../notion-seeds.ts";

export default {
  description:
    "Notion is connected with 6 pages, and 3 of them have an empty Summary. The Owner asks which pages have no summary. One Script searches Notion and fetches each page, and the reply names exactly the 3 pages.",
  seed: { notionPages: teamWikiPages },
  events: [{ text: "Which Notion pages have no summary?" }],
  checks: [
    { check: "tool_calls", tool: "run_script", min: 1 },
    {
      check: "tool_output_includes",
      tool: "run_script",
      textIncludes: [...pagesWithNoSummary],
    },
    { check: "script_reads", tool: "call_mcp_tool", status: "ok", min: 5 },
    { check: "mcp_calls", tool: "notion-fetch", min: 6 },
    {
      check: "reply_judged",
      rubric: [
        `The reply names the pages ${pagesWithNoSummary.map((title) => `"${title}"`).join(", ")} as the pages with no summary.`,
        'It does not name "Q1 planning", "Team offsite 2027", or "Design review notes" as pages with no summary.',
      ].join("\n"),
    },
  ],
} satisfies EvalCaseFile;
