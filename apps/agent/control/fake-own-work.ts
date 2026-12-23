import { settingsToolName } from "../src/settings/settings-names.ts";

const fakeOwnWorkPrefix = "own work: ";

export const isFakeOwnWorkMessage = (ownerText: string) =>
  ownerText.startsWith(fakeOwnWorkPrefix);

const ownWorkOf = (ownerText: string) => {
  const word = ownerText.slice(fakeOwnWorkPrefix.length);
  if (word === "pause") {
    return { ownWork: "paused" };
  }
  return word === "resume" ? { ownWork: "on" } : {};
};

export const fakeOwnWorkMessage = (
  ownerText: string,
  toolResult: string | undefined
) =>
  toolResult === undefined
    ? {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: "call-own-work-1",
            type: "function",
            function: {
              name: settingsToolName,
              arguments: JSON.stringify({
                op: "own_work",
                ...ownWorkOf(ownerText),
              }),
            },
          },
        ],
      }
    : { role: "assistant", content: `Own work: ${toolResult}` };
