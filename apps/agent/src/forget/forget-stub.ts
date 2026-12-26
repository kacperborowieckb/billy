import { Schema } from "effect";

import { journalRecordWithChangedContent } from "../journal/journal-content.ts";

export const forgottenText = "Forgotten";

export const forgottenId = "forgotten";

export const stubbedProposal = JSON.stringify({
  choices: [{ name: forgottenText, actions: [] }],
});

export const stubbedServerAnswer = JSON.stringify({ action: "decline" });

export const stubbedFrozenInput = "{}";

export const stubbedServerQuestion = JSON.stringify({
  catalogId: forgottenId,
  tool: forgottenId,
  serviceName: forgottenText,
  form: {
    inputKey: forgottenId,
    message: forgottenText,
    field: forgottenId,
    choices: [{ value: forgottenId, label: forgottenText }],
  },
  sentArguments: {},
  round: 0,
});

const scrubbedOf = (text: string, ids: readonly string[]) => {
  let scrubbed = text;
  for (const id of ids) {
    scrubbed = scrubbed.replaceAll(id, forgottenId);
  }
  return scrubbed;
};

export const stubbedJournalRecord = (
  record: string,
  forgottenIds: readonly string[]
) => {
  const parsed: unknown = Schema.decodeUnknownSync(
    Schema.fromJsonString(Schema.Unknown)
  )(record);
  const redacted = journalRecordWithChangedContent(parsed, () => forgottenText);
  return scrubbedOf(JSON.stringify(redacted), forgottenIds);
};
