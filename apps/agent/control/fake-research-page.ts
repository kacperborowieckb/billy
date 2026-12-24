import { billyPagesToolName } from "../src/billy-page/billy-page-values.ts";
import { searchWebToolName } from "../src/web-search/web-search-names.ts";
import { firstFoundUrl } from "./fake-web-search.ts";

const updateLabel = "The Owner tapped Update on a page";

const flatsLayout = `<h1>Flats near the park</h1>
<billy-table of="found.flats" label="Flats" sort><billy-column of="name" label="Flat"></billy-column><billy-column of="price" label="Price"></billy-column></billy-table>
<ul><li data-each="flat in found.flats"><a href="{{flat.url}}">{{flat.name}}</a></li></ul>`;

const callOf = (id: string, name: string, input: object) => ({
  role: "assistant",
  content: null,
  tool_calls: [
    {
      id,
      type: "function",
      function: { name, arguments: JSON.stringify(input) },
    },
  ],
});

const flatsAt = (url: string, isUpdate: boolean) => ({
  flats: [
    isUpdate
      ? { name: "Flat by the river", price: 2600, url }
      : { name: "Flat by the park", price: 2800, url },
    { name: "Flat by the lake", price: 3100, url },
  ],
});

export const fakeResearchPageJobMessage = (
  jobContext: string,
  results: readonly string[]
) => {
  const isUpdate = jobContext.includes(updateLabel);
  const [searchResult, pageResult] = results;
  if (searchResult === undefined) {
    return callOf("call-page-job-1", searchWebToolName, {
      query: "flats near the park",
    });
  }
  if (pageResult === undefined) {
    const data = flatsAt(firstFoundUrl(searchResult) ?? "", isUpdate);
    return callOf(
      "call-page-job-2",
      billyPagesToolName,
      isUpdate
        ? { op: "update", data }
        : {
            op: "make",
            request: "Compare the flats near the park",
            name: "Flats",
            locale: "en-GB",
            layout: flatsLayout,
            sources: [
              {
                kind: "research",
                name: "found",
                label: "What I found on the web",
                data,
              },
            ],
          }
    );
  }
  return callOf("call-page-job-3", "finish_job", {
    result: /"status":"(?:ready|stored)"/u.test(pageResult)
      ? "The page compares the flats."
      : `Sorry, no page: ${pageResult}`,
  });
};
