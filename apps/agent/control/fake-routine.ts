export const fakeRoutinePrefix = "routine: ";
export const fakeForgetRoutinePrefix = "forget routine: ";

const localClockPattern =
  /Current local time of the Owner: [^,]+, (?<hour>\d{2}):(?<minute>\d{2}) /u;

const minutesInDay = 24 * 60;

const twoDigits = (value: number) => String(value).padStart(2, "0");

const nextMinuteOf = (systemText: string) => {
  const groups = localClockPattern.exec(systemText)?.groups;
  const minutes =
    (Number(groups?.["hour"] ?? 0) * 60 + Number(groups?.["minute"] ?? 0) + 1) %
    minutesInDay;
  return `${twoDigits(Math.floor(minutes / 60))}:${twoDigits(minutes % 60)}`;
};

const routineIdOf = (systemText: string, name: string) =>
  systemText
    .split("\n")
    .map((line) => /^- (?<id>[^:]+): (?<rest>.*)$/u.exec(line)?.groups)
    .find((groups) =>
      groups?.["rest"]?.startsWith(`${name}, daily check-in`)
    )?.["id"];

const toolCall = (name: string, input: Record<string, unknown>) => ({
  role: "assistant",
  content: null,
  tool_calls: [
    {
      id: `call-${name}`,
      type: "function",
      function: { name, arguments: JSON.stringify(input) },
    },
  ],
});

export const isFakeRoutineMessage = (ownerText: string) =>
  ownerText.startsWith(fakeRoutinePrefix) ||
  ownerText.startsWith(fakeForgetRoutinePrefix);

const fakeSetUpMessage = (
  name: string,
  toolResult: string | undefined,
  systemText: string
) => {
  if (toolResult === undefined) {
    return toolCall("change_routine", {
      op: "set_up",
      values: { name, checkInTime: nextMinuteOf(systemText) },
    });
  }
  return {
    role: "assistant",
    content: toolResult.includes('"routineId"')
      ? `Routine ready: ${name}.`
      : `Sorry, no Routine: ${toolResult}`,
  };
};

const fakeForgetRoutineMessage = (
  name: string,
  toolResult: string | undefined,
  systemText: string
) => {
  if (toolResult !== undefined) {
    return {
      role: "assistant",
      content: toolResult.includes("preview_waits_for_tap")
        ? "Preview ready, tap Approve to delete."
        : `Sorry, no preview: ${toolResult}`,
    };
  }
  const routineId = routineIdOf(systemText, name);
  return routineId === undefined
    ? { role: "assistant", content: "I do not know this Routine." }
    : toolCall("forget_preview", {
        noteIds: [],
        profileEntryIds: [],
        routineIds: [routineId],
      });
};

export const fakeRoutineMessage = (
  ownerText: string,
  toolResult: string | undefined,
  systemText: string
) =>
  ownerText.startsWith(fakeForgetRoutinePrefix)
    ? fakeForgetRoutineMessage(
        ownerText.slice(fakeForgetRoutinePrefix.length),
        toolResult,
        systemText
      )
    : fakeSetUpMessage(
        ownerText.slice(fakeRoutinePrefix.length),
        toolResult,
        systemText
      );
