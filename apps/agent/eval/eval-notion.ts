import { textResult } from "../control/fake-mcp-options.ts";
import { createFakeMcpServer } from "../control/fake-mcp-server.ts";
import { fakeNotionTools } from "../control/mcp-flow/fake-notion-tools.ts";
import type { SeedNotionPage } from "./eval-contract.ts";

export const evalNotionOrigin = "https://mcp.notion.com";

interface EvalNotionPage {
  readonly id: string;
  readonly url: string;
  readonly title: string;
  readonly summary: string;
  readonly content: string;
}

const pageIdOf = (position: number) =>
  `0e7a1c2d-4b5f-4a6e-9c8d-${String(position + 1).padStart(12, "0")}`;

const evalNotionPagesOf = (
  seeded: readonly SeedNotionPage[]
): readonly EvalNotionPage[] =>
  seeded.map((page, position) => {
    const id = pageIdOf(position);
    return {
      id,
      url: `https://www.notion.so/${id.replaceAll("-", "")}`,
      title: page.title,
      summary: page.summary ?? "",
      content: page.content,
    };
  });

const searchResultOf = ({ id, url, title }: EvalNotionPage) => ({
  id,
  title,
  url,
  type: "page",
});

const fetchedPageOf = ({
  id,
  url,
  title,
  summary,
  content,
}: EvalNotionPage) => ({
  id,
  url,
  title,
  properties: { Summary: summary },
  content,
});

const requestedIdOf = (args: Record<string, unknown>) => {
  const requested = args["id"] ?? args["page_id"] ?? args["url"];
  return typeof requested === "string" ? requested : "";
};

const matchesRequest = (page: EvalNotionPage, requested: string) =>
  requested !== "" &&
  (requested === page.id ||
    requested === page.url ||
    page.url.endsWith(requested.replaceAll("-", "")));

const answerOf =
  (pages: readonly EvalNotionPage[]) =>
  (name: string, args: Record<string, unknown>) => {
    if (name === "notion-search") {
      return textResult(
        JSON.stringify({
          type: "workspace_search",
          results: pages.map(searchResultOf),
        })
      );
    }
    if (name === "notion-fetch") {
      const requested = requestedIdOf(args);
      const page = pages.find((candidate) =>
        matchesRequest(candidate, requested)
      );
      return page === undefined
        ? textResult(`No page with the id ${requested}`, true)
        : textResult(JSON.stringify(fetchedPageOf(page)));
    }
    return textResult(JSON.stringify({ ok: true }));
  };

export const createEvalNotion = (seeded: readonly SeedNotionPage[]) =>
  createFakeMcpServer({
    tools: fakeNotionTools,
    answerTool: answerOf(evalNotionPagesOf(seeded)),
  });
