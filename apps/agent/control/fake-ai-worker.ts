import { WorkerEntrypoint } from "cloudflare:workers";

const failingQuery = "broken";
const emptyQuery = "nothing";

interface SearchRequest {
  readonly query: string;
  readonly provider: string;
  readonly limit: number;
}

const itemsFor = ({ query, provider, limit }: SearchRequest) =>
  query === emptyQuery
    ? []
    : [1, 2]
        .map((position) => ({
          url: `https://search.example/${position}`,
          title: `Result ${position} for ${query}`,
          description: `Fake result from ${provider}`,
        }))
        .slice(0, limit);

export class FakeAi extends WorkerEntrypoint {
  // oxlint-disable-next-line class-methods-use-this
  websearch(request: SearchRequest) {
    return request.query === failingQuery
      ? Response.json({ error: "fake provider failure" }, { status: 502 })
      : Response.json({ items: itemsFor(request) });
  }
}

export default {
  fetch: () => new Response(null, { status: 404 }),
};
