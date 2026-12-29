import {
  logWorkToolName,
  workLogToolName,
} from "../src/work-log/work-log-values.ts";

export const fakeLogWatchPrefix = "watch with log: ";

const fakeWorkLogRequest = "work log";

const fakeDeleteWorkLogRequest = "work log: delete all";

const listedEntryId = /, id (?<entryId>[0-9a-f-]{36})/gu;

const callOf = (name: string, input: object, step = name) => ({
  role: "assistant",
  content: null,
  tool_calls: [
    {
      id: `call-${step}`,
      type: "function",
      function: { name, arguments: JSON.stringify(input) },
    },
  ],
});

const loggedFinding = /"finding":"(?<newness>new|seen)"/gu;

export const fakeLogWorkMessage = (
  match: string,
  toolResult: string | undefined
) => {
  if (toolResult === undefined) {
    return callOf(logWorkToolName, {
      entries: [
        {
          kind: "found",
          text: `The newest match is ${match}`,
          findingKey: "newest",
        },
        { kind: "found", text: match, findingKey: match },
      ],
    });
  }
  const [newest, matched] = [...toolResult.matchAll(loggedFinding)].map(
    ({ groups }) => groups?.["newness"] ?? "not logged"
  );
  return {
    role: "assistant",
    content: `Logged: the same key is ${newest ?? "not logged"}, ${match} is ${matched ?? "not logged"}.`,
  };
};

export const isFakeWorkLogMessage = (request: string) =>
  request === fakeWorkLogRequest || request === fakeDeleteWorkLogRequest;

export const fakeWorkLogMessage = (
  request: string,
  toolResult: string | undefined
) => {
  if (toolResult === undefined) {
    return callOf(workLogToolName, { op: "list" }, `${workLogToolName}-list`);
  }
  const entryIds = [...toolResult.matchAll(listedEntryId)].map(
    ({ groups }) => groups?.["entryId"] ?? ""
  );
  return request === fakeDeleteWorkLogRequest && entryIds.length > 0
    ? callOf(workLogToolName, { op: "delete", entryIds })
    : { role: "assistant", content: `Work Log: ${toolResult}` };
};
