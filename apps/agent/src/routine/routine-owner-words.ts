import type { WorkCall } from "../personal-agent/recorded-tool.ts";
import { valuesFoundInWords } from "./owner-words.ts";
import type { CheckedEntry, EntrySource } from "./tracker-entries.ts";

const ownerSource: EntrySource = {
  recordState: "confirmed",
  trustLevel: "owner",
};

const draftSource: EntrySource = {
  recordState: "draft",
  trustLevel: "untrusted",
};

export const entrySourceOf =
  ({ markedUntrusted, ownerApproval, ownerWords }: WorkCall) =>
  ({ fields, values }: CheckedEntry): EntrySource => {
    if (ownerApproval !== undefined) {
      return {
        recordState: "confirmed",
        trustLevel: ownerApproval.questionTurn.trustLevel,
      };
    }
    if (ownerWords === undefined) {
      return draftSource;
    }
    return !markedUntrusted || valuesFoundInWords(fields, values, ownerWords)
      ? ownerSource
      : draftSource;
  };
