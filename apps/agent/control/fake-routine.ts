export const fakeRoutinePrefix = "routine: ";
export const fakeForgetRoutinePrefix = "forget routine: ";
export const fakeRoutineOpPrefix = "routine op: ";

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

const untrustedOpeningPrefix = "[Untrusted Content:";

const isListedName = (
  rest: string | undefined,
  nextLines: readonly string[],
  name: string
) =>
  rest?.startsWith(`${name}, check-in `) === true ||
  (rest?.startsWith(untrustedOpeningPrefix) === true && nextLines[0] === name);

const listedRoutineOf = (systemText: string, name: string) => {
  const lines = systemText.split("\n");
  return lines
    .map((line, index) => ({
      groups: /^- (?<id>\S+) v(?<version>\d+): (?<rest>.*)$/u.exec(line)
        ?.groups,
      nextLines: lines.slice(index + 1),
    }))
    .find(({ groups, nextLines }) =>
      isListedName(groups?.["rest"], nextLines, name)
    )?.groups;
};

const routineIdOf = (systemText: string, name: string) =>
  listedRoutineOf(systemText, name)?.["id"];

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
  ownerText.startsWith(fakeForgetRoutinePrefix) ||
  ownerText.startsWith(fakeRoutineOpPrefix);

const decodedJsonObject = (text: string | undefined): Record<string, unknown> =>
  text === undefined || text === "" ? {} : JSON.parse(text);

const routineOpCallOf = (
  op: string,
  listed: Record<string, string>,
  values: Record<string, unknown>
) => {
  const routineId = listed["id"] ?? "";
  const version = Number(listed["version"]);
  if (op === "entries" || op === "cannot_compute") {
    return toolCall("routines", { op, routineId, ...values });
  }
  if (op === "query") {
    return toolCall("routines", { op, routineId, query: values });
  }
  if (op === "log") {
    return toolCall("change_routine", {
      op,
      values: { entries: [{ routineId, values }] },
    });
  }
  return toolCall("change_routine", {
    op,
    values: { routineId, version, ...values },
  });
};

const fakeRoutineOpMessage = (
  command: string,
  toolResult: string | undefined,
  systemText: string
) => {
  if (toolResult !== undefined) {
    return { role: "assistant", content: `Result: ${toolResult}` };
  }
  const [op = "", name = "", json] = command.split("|");
  const listed = listedRoutineOf(systemText, name);
  return listed === undefined
    ? { role: "assistant", content: "I do not know this Routine." }
    : routineOpCallOf(op, listed, decodedJsonObject(json));
};

const fakeSetUpMessage = (
  command: string,
  toolResult: string | undefined,
  systemText: string
) => {
  const [name = "", json] = command.split("|");
  if (toolResult === undefined) {
    return toolCall("change_routine", {
      op: "set_up",
      values: {
        name,
        checkInTime: nextMinuteOf(systemText),
        ...decodedJsonObject(json),
      },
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
) => {
  if (ownerText.startsWith(fakeRoutineOpPrefix)) {
    return fakeRoutineOpMessage(
      ownerText.slice(fakeRoutineOpPrefix.length),
      toolResult,
      systemText
    );
  }
  return ownerText.startsWith(fakeForgetRoutinePrefix)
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
};
