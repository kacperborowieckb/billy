import { billyPagesToolName } from "../src/billy-page/billy-page-values.ts";
import { toolCall } from "./fake-routine.ts";

const fakeRemoveSecondRequest = "remove the second one";

const fakeDeletePageRequest = "delete that page";

export const isFakePageChange = (request: string) =>
  request === fakeRemoveSecondRequest || request === fakeDeletePageRequest;

const shownPageIdPattern = /pageId (?<pageId>[\da-f-]{36})/gu;

const listedPageIdPattern = /"pages":\[\{"pageId":"(?<pageId>[^"]+)"/u;

const say = (content: string) => ({ role: "assistant", content });

export const fakePageChangeMessage = (
  request: string,
  toolResult: string | undefined,
  systemText: string
) => {
  const listedPageId = listedPageIdPattern.exec(toolResult ?? "")?.groups?.[
    "pageId"
  ];
  if (toolResult !== undefined && listedPageId === undefined) {
    return say(
      toolResult.includes('"changed"') || toolResult.includes('"deleted"')
        ? "The page is changed."
        : `Sorry, no change: ${toolResult}`
    );
  }
  const pageId =
    listedPageId ??
    [...systemText.matchAll(shownPageIdPattern)].at(-1)?.groups?.["pageId"];
  if (pageId === undefined) {
    return toolCall(billyPagesToolName, { op: "list" }, "call-list-pages");
  }
  return toolCall(
    billyPagesToolName,
    request === fakeDeletePageRequest
      ? { op: "delete", pageId }
      : {
          op: "change",
          pageId,
          request: "Compare the flats near the park, without the second one",
          sources: [{ kind: "kept", name: "found", leaveOut: ["flats.1"] }],
        }
  );
};
