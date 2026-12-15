export const fakeQuietHoursPrefix = "quiet hours: ";

export const isFakeQuietHoursMessage = (ownerText: string) =>
  ownerText.startsWith(fakeQuietHoursPrefix);

export const fakeQuietHoursMessage = (
  ownerText: string,
  toolResult: string | undefined
) => {
  if (toolResult !== undefined) {
    return { role: "assistant", content: `Quiet Hours: ${toolResult}` };
  }
  const [start, end] = ownerText.slice(fakeQuietHoursPrefix.length).split("-");
  return {
    role: "assistant",
    content: null,
    tool_calls: [
      {
        id: "call-quiet-hours-1",
        type: "function",
        function: {
          name: "quiet_hours",
          arguments: JSON.stringify({ start, end }),
        },
      },
    ],
  };
};
