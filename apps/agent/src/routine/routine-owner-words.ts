import {
  savingRunOfCall,
  trustLevelOfSavedValues,
} from "../approval/saved-value-trust.ts";
import type { WorkCall } from "../personal-agent/recorded-tool.ts";
import type { CheckedEntry, EntrySource } from "./tracker-entries.ts";

const draftSource: EntrySource = {
  recordState: "draft",
  trustLevel: "untrusted",
};

export const entrySourceOf =
  (call: WorkCall, ownerWords: string | undefined) =>
  ({ fields, values }: CheckedEntry): EntrySource => {
    const trustLevel = trustLevelOfSavedValues(
      [{ _tag: "TrackerValues", fields, values }],
      savingRunOfCall(call, ownerWords)
    );
    if (call.ownerApproval !== undefined) {
      return { recordState: "confirmed", trustLevel };
    }
    return ownerWords === undefined || trustLevel === "untrusted"
      ? draftSource
      : { recordState: "confirmed", trustLevel };
  };
