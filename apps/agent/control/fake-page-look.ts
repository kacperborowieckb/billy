import {
  pageLookMarker,
  reportLookToolName,
} from "../src/billy-page/page-look-names.ts";
import type { ChatCompletionBodySchema } from "./fake-completion.ts";

type ChatMessages = (typeof ChatCompletionBodySchema.Type)["messages"];

export const requestSeenAsBroken = "with text over text";

export const isFakePageLookRequest = (messages: ChatMessages) =>
  String(messages.find(({ role }) => role === "system")?.content).startsWith(
    pageLookMarker
  );

export const fakePageLookMessage = (messages: ChatMessages) => {
  const seen = JSON.stringify(
    messages.findLast(({ role }) => role === "user")?.content
  );
  const problems = seen.includes(requestSeenAsBroken)
    ? ["The total lies over the title. Put them one under the other."]
    : [];
  return {
    role: "assistant",
    content: null,
    tool_calls: [
      {
        id: "call-page-look",
        type: "function",
        function: {
          name: reportLookToolName,
          arguments: JSON.stringify({ problems }),
        },
      },
    ],
  };
};
