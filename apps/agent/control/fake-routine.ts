import { routinesToolName } from "../src/routine/routine-tool-names.ts";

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

export const routineIdOf = (systemText: string, name: string) =>
  listedRoutineOf(systemText, name)?.["id"];

export const toolCall = (
  name: string,
  input: Record<string, unknown>,
  id = `call-${name}`
) => ({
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

const queuedLogValuesPattern = /routine op: log\|(?<name>[^|\n]*)\|\|/u;

export const asksForQueuedLogValues = (ownerText: string) =>
  queuedLogValuesPattern.test(ownerText);

export const withQueuedLogValues = (ownerText: string, values: string) =>
  ownerText.replace(
    queuedLogValuesPattern,
    (_command, name: string) => `${fakeRoutineOpPrefix}log|${name}|${values}|`
  );

export const isFakeRoutineMessage = (ownerText: string) =>
  ownerText.startsWith(fakeRoutinePrefix) ||
  ownerText.startsWith(fakeForgetRoutinePrefix) ||
  ownerText.startsWith(fakeRoutineOpPrefix);

const decodedJsonObject = (text: string | undefined): Record<string, unknown> =>
  text === undefined || text === "" ? {} : JSON.parse(text);

const opsOfARoutine = new Set(["describe", "entries", "cannot_compute"]);

const opsOfARoutineVersion = new Set(["change", "pause", "hold", "resume"]);

const routineOpCallOf = (
  op: string,
  listed: Record<string, string>,
  values: Record<string, unknown>
) => {
  const routineId = listed["id"] ?? "";
  const version = Number(listed["version"]);
  if (opsOfARoutine.has(op)) {
    return toolCall(routinesToolName, { op, routineId, ...values });
  }
  if (op === "query") {
    return toolCall(routinesToolName, { op, routineId, query: values });
  }
  if (op === "log") {
    return toolCall(routinesToolName, {
      op,
      entries: [{ routineId, values }],
    });
  }
  return toolCall(routinesToolName, {
    op,
    ...(opsOfARoutineVersion.has(op) ? { routineId, version } : {}),
    ...values,
  });
};

const scriptOp = "script";

const trackerIdOfListed = (listed: Record<string, string> | undefined) =>
  /; Tracker (?<id>\S+) v/u.exec(listed?.["rest"] ?? "")?.groups?.["id"];

const fakeScriptCall = (command: string, systemText: string) => {
  const namesEnd = command.indexOf("|");
  const names = command.slice(0, namesEnd).split(",");
  const trackerIds = names.map((name) =>
    trackerIdOfListed(listedRoutineOf(systemText, name))
  );
  if (namesEnd === -1 || trackerIds.includes(undefined)) {
    return { role: "assistant", content: "I do not know this Routine." };
  }
  let script = command.slice(namesEnd + 1);
  for (const [index, name] of names.entries()) {
    script = script.replaceAll(`$${name}`, JSON.stringify(trackerIds[index]));
  }
  return toolCall("run_script", { sources: { trackerIds }, script });
};

const sourcesOp = "sources";

const fakeSourcesCall = (command: string) => {
  const sourcesEnd = command.indexOf("|");
  return sourcesEnd === -1
    ? { role: "assistant", content: "I need sources and a Script." }
    : toolCall("run_script", {
        sources: JSON.parse(command.slice(0, sourcesEnd)),
        script: command.slice(sourcesEnd + 1),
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
  if (command.startsWith(`${scriptOp}|`)) {
    return fakeScriptCall(command.slice(scriptOp.length + 1), systemText);
  }
  if (command.startsWith(`${sourcesOp}|`)) {
    return fakeSourcesCall(command.slice(sourcesOp.length + 1));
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
    return toolCall(routinesToolName, {
      op: "set_up",
      name,
      checkInTime: nextMinuteOf(systemText),
      ...decodedJsonObject(json),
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
