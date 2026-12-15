import { loadToolsToolName } from "../src/deferred-tools/load-tools-names.ts";
import { fakeToolReferenceStart } from "./fake-anthropic-messages.ts";

const fakeLoadToolsPrefix = "load tools: ";
const thenSeparator = " then ";

export const isFakeLoadToolsMessage = (ownerText: string) =>
  ownerText.startsWith(fakeLoadToolsPrefix);

const isLoadResult = (toolResult: string) =>
  toolResult.startsWith(fakeToolReferenceStart) ||
  toolResult.startsWith('{"loaded":');

export const fakeLoadToolsMessage = <Message>(
  ownerText: string,
  toolResult: string | undefined,
  answerTo: (request: string, toolResult: string | undefined) => Message
) => {
  const [names = "", next] = ownerText
    .slice(fakeLoadToolsPrefix.length)
    .split(thenSeparator);
  if (toolResult === undefined) {
    return {
      role: "assistant",
      content: null,
      tool_calls: [
        {
          id: "call-load-tools-1",
          type: "function",
          function: {
            name: loadToolsToolName,
            arguments: JSON.stringify({ names: names.split(", ") }),
          },
        },
      ],
    };
  }
  if (next === undefined) {
    return { role: "assistant", content: `Load result: ${toolResult}` };
  }
  return answerTo(next, isLoadResult(toolResult) ? undefined : toolResult);
};
