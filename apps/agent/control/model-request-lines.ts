import type { FakeModelCall } from "./fake-model-call.ts";

const systemRole = "system";

export const firstTurnCallOf = (calls: readonly FakeModelCall[]) =>
  calls.find(({ purpose }) => purpose === "turn");

export const modelRequestLines = (call: FakeModelCall | undefined) => {
  if (call === undefined) {
    return ["Model request of the newest Turn: the fake model got none."];
  }
  const systemText = call.messages
    .filter(({ role }) => role === systemRole)
    .map(({ text }) => text)
    .join("\n");
  const rows = call.messages.filter(({ role }) => role !== systemRole);
  return [
    `Model request of the newest Turn (first call, model ${call.model}, ${rows.length} history rows):`,
    `System text:\n${systemText}`,
    ...rows.map(
      ({ role, text }, index) => `History row ${index + 1} (${role}):\n${text}`
    ),
  ];
};
