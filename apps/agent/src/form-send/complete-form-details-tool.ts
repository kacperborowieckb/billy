import type { JSONValue } from "ai";
import { Effect, Option, Schema } from "effect";

import type { BackgroundJobs } from "../background-job/background-jobs.ts";
import {
  finishJobToolName,
  keepWorkingToolName,
} from "../background-job/job-turn-tools.ts";
import {
  contactDetailNames,
  contactDetailWords,
} from "../contact-details/contact-detail-names.ts";
import type { ContactDetailName } from "../contact-details/contact-detail-names.ts";
import { checkedDetailFromProfile } from "../contact-details/contact-details-tool.ts";
import type { ContactDetails } from "../contact-details/contact-details.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import type { AgentTool } from "../model-gateway/agent-tool.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { RecordedToolServices } from "../personal-agent/recorded-tool.ts";
import { formsOfReport } from "../prepared-form/prepared-form.ts";
import type { Profile } from "../profile/profile.ts";
import {
  completeFormDetailsToolName,
  offerFormToolName,
} from "./form-tool-names.ts";
import { missingDetailsTextOf } from "./send-texts.ts";

const CompleteFormDetailsInput = Schema.Struct({
  form: Schema.Int.pipe(
    Schema.annotate({
      description: "The number of the form, from the task that prepared it.",
    })
  ),
  fromProfile: Schema.Array(
    Schema.Struct({
      name: Schema.Literals(contactDetailNames),
      value: Schema.String.pipe(
        Schema.annotate({
          description: "The value, copied exactly from the fact.",
        })
      ),
      profileEntryId: Schema.String.pipe(
        Schema.annotate({ description: "The entry id of the fact." })
      ),
    })
  ).pipe(
    Schema.annotate({
      description:
        "Each missing detail that a fact of the Profile in the Owner Context Block holds. An empty list when no fact holds one.",
    })
  ),
});

type FormDetailsInput = typeof CompleteFormDetailsInput.Type;

const notCompletedMessage =
  "The details of the form were not completed, and the Owner was not asked.";

const notReached = Effect.mapError(
  () => new ToolFailed({ message: notCompletedMessage })
);

export interface CompleteFormDetailsServices extends RecordedToolServices {
  readonly backgroundJobs: Pick<BackgroundJobs["Service"], "forms">;
  readonly contactDetails: Pick<ContactDetails["Service"], "known" | "set">;
  readonly profile: Pick<Profile["Service"], "read">;
}

const wordsOf = (names: readonly ContactDetailName[]) =>
  names.map((name) => contactDetailWords[name]);

export const completeFormDetailsTool = (
  services: CompleteFormDetailsServices,
  {
    jobId,
    onMessageWaits,
  }: { readonly jobId: string; readonly onMessageWaits: () => void }
): AgentTool => {
  const { backgroundJobs, contactDetails, eventId } = services;

  const complete = Effect.fnUntraced(function* complete({
    form: formNumber,
    fromProfile,
  }: FormDetailsInput): Effect.fn.Return<JSONValue, ToolFailed> {
    const key = { jobId, formNumber };
    const row = Option.getOrUndefined(
      yield* notReached(backgroundJobs.forms.byKey(key))
    );
    const forms = row === undefined ? [] : formsOfReport(row.report);
    const [first] = forms;
    if (row === undefined || first === undefined || row.sendOutcome !== null) {
      return yield* Effect.fail(
        new ToolFailed({
          message: `This job has no form with the number ${formNumber} that is ready.`,
        })
      );
    }
    const needed = [...new Set(forms.flatMap(({ details }) => details))];
    const before = yield* notReached(contactDetails.known(needed));
    for (const { name, value, profileEntryId } of fromProfile) {
      if (before.missing.includes(name)) {
        const detail = yield* checkedDetailFromProfile(
          services,
          { name, value: value.trim(), profileEntryId },
          eventId
        );
        yield* notReached(contactDetails.set(detail));
      }
    }
    const { missing } = yield* notReached(contactDetails.known(needed));
    if (missing.length === 0) {
      return { missing: [], next: `Call ${offerFormToolName} now.` };
    }
    const asked = yield* notReached(
      backgroundJobs.forms.askOwner(key, {
        kind: "form",
        text: missingDetailsTextOf(first, missing),
      })
    );
    if (!asked) {
      return {
        missing: wordsOf(missing),
        next: `The Owner was asked one time already. Do not ask again: end with ${finishJobToolName} and [{"form": ${formNumber}}].`,
      };
    }
    onMessageWaits();
    return {
      missing: wordsOf(missing),
      next: `Code asked the Owner. End the step with ${keepWorkingToolName}: the job goes on when the details are there.`,
    };
  });

  return recordedTool<FormDetailsInput, JSONValue, unknown>(services, {
    name: completeFormDetailsToolName,
    description:
      "Complete the Contact Details that a ready form needs and that are not kept. First look in the facts of the Profile and give each missing detail that a fact holds. Code keeps it, and asks the Owner one time for the rest.",
    inputSchema: CompleteFormDetailsInput,
    callClass: "Read",
    failureMessage: notCompletedMessage,
    work: complete,
  });
};
