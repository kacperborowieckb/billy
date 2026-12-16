import { settingsToolName } from "../src/settings/settings-names.ts";

const fakeMuteKindPrefix = "mute kind: ";
const fakeUnmuteKindPrefix = "unmute kind: ";

export const isFakeMuteMessage = (ownerText: string) =>
  ownerText.startsWith(fakeMuteKindPrefix) ||
  ownerText.startsWith(fakeUnmuteKindPrefix);

const muteInputOf = (ownerText: string) =>
  ownerText.startsWith(fakeUnmuteKindPrefix)
    ? {
        op: "mutes",
        action: "undo",
        scope: "kind",
        kind: ownerText.slice(fakeUnmuteKindPrefix.length),
      }
    : {
        op: "mutes",
        action: "mute",
        scope: "kind",
        kind: ownerText.slice(fakeMuteKindPrefix.length),
      };

export const fakeMuteMessage = (
  ownerText: string,
  toolResult: string | undefined
) =>
  toolResult === undefined
    ? {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: "call-mute-1",
            type: "function",
            function: {
              name: settingsToolName,
              arguments: JSON.stringify(muteInputOf(ownerText)),
            },
          },
        ],
      }
    : { role: "assistant", content: `Mute result: ${toolResult}` };
