import { DateTime, Effect, Option } from "effect";

import type { ApprovalRunOutcome } from "../approval/approval-answering.ts";
import { backgroundJobRunOrigin } from "../approval/approval-origin.ts";
import type { PendingApprovals } from "../approval/pending-approvals.ts";
import type { BackgroundJobs } from "../background-job/background-jobs.ts";
import { jobTurnEventIdOf } from "../background-job/job-turn-event-id.ts";
import type { ContactDetails } from "../contact-details/contact-details.ts";
import type { TrustLevel } from "../notes/note.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import type { PreparedForm } from "../prepared-form/prepared-form.ts";
import { askCodeText, codeNotEnteredText, noCodeText } from "./code-texts.ts";
import { untilOf } from "./code-wait.ts";
import { earlierSendTextsOf } from "./form-lines.ts";
import { formOfferOf, noCardReasonOf } from "./form-offer.ts";
import type { FormOffer } from "./form-offer.ts";
import { offerFormToolName } from "./form-tool-names.ts";
import type { SendOutcomeName, SendResult } from "./send-outcome.ts";
import { doItYourselfText, notSentTextOf, sentTextOf } from "./send-texts.ts";

export interface SettleServices {
  readonly database: AgentStorage["Service"]["database"];
  readonly backgroundJobs: Pick<
    BackgroundJobs["Service"],
    "formCodes" | "forms" | "isRunning"
  >;
  readonly contactDetails: Pick<ContactDetails["Service"], "known">;
  readonly draftProposal: PendingApprovals["Service"]["draftProposal"];
}

export interface TappedForm {
  readonly jobId: string;
  readonly stepNumber: number;
  readonly formNumber: number;
  readonly form: PreparedForm;
  readonly until: DateTime.Utc;
  readonly trustLevel: TrustLevel;
}

type NewCardResult = Extract<
  SendResult,
  { readonly _tag: "AskAgain" | "Changed" }
>;

const proposalOf = ({ cardText, choices }: FormOffer) => ({
  cardText,
  choices: choices.map(({ name, calls }) => ({
    name,
    actions: calls.map(({ input, summary }) => ({
      toolName: offerFormToolName,
      frozenInput: input,
      summary,
      callClass: "AlwaysAsk" as const,
      quick: false,
    })),
  })),
});

const draftNewCard = Effect.fnUntraced(function* draftNewCard(
  { backgroundJobs, contactDetails, draftProposal }: SettleServices,
  { jobId, stepNumber, formNumber, until, trustLevel }: TappedForm,
  form: PreparedForm
) {
  const { known, missing } = yield* contactDetails.known(form.details);
  if (
    missing.length > 0 ||
    noCardReasonOf([form]) !== undefined ||
    DateTime.isLessThanOrEqualTo(until, yield* DateTime.now)
  ) {
    return false;
  }
  const turnEventId = jobTurnEventIdOf(jobId, stepNumber);
  const kept = yield* backgroundJobs.forms.keep({
    jobId,
    preparedInEventId: turnEventId,
    report: { _tag: "Prepared", forms: [form] },
  });
  if (Option.isNone(kept)) {
    return false;
  }
  const offer = formOfferOf({
    formNumber: kept.value,
    forms: [form],
    details: known,
    until,
    earlierSends: earlierSendTextsOf(
      (yield* backgroundJobs.forms.ofJob(jobId)).filter(
        (other) => other.formNumber !== formNumber
      )
    ),
  });
  if (offer === undefined) {
    yield* backgroundJobs.forms.remove({ jobId, formNumber: kept.value });
    return false;
  }
  yield* draftProposal({
    proposal: proposalOf(offer),
    turnEventId,
    toolCallId: `form-card-${crypto.randomUUID()}`,
    trustLevel,
    origin: backgroundJobRunOrigin(jobId, stepNumber),
    expiresAt: until,
  });
  return true;
});

const settleWithNewCard = Effect.fnUntraced(function* settleWithNewCard(
  services: SettleServices,
  tapped: TappedForm,
  result: NewCardResult
) {
  const { forms } = services.backgroundJobs;
  const hasNewCard = yield* draftNewCard(services, tapped, result.form);
  const text = notSentTextOf(tapped.form, result);
  yield* forms.settleSend(
    tapped,
    hasNewCard ? "changed" : "failed",
    hasNewCard
      ? {
          kind: "cards",
          text,
          approvalsEventId: jobTurnEventIdOf(tapped.jobId, tapped.stepNumber),
        }
      : { kind: "form", text: `${text} ${doItYourselfText(tapped.form)}` }
  );
  return hasNewCard ? "changed" : "failed";
});

const askForCode = Effect.fnUntraced(function* askForCode(
  { backgroundJobs }: SettleServices,
  tapped: TappedForm,
  holdMillis: number
): Effect.fn.Return<SendOutcomeName, unknown> {
  const { jobId, formNumber, form } = tapped;
  if (!(yield* backgroundJobs.isRunning(jobId))) {
    yield* backgroundJobs.forms.settleSend(tapped, "unconfirmed", {
      kind: "form",
      text: noCodeText(form, "stopped"),
    });
    return "unconfirmed";
  }
  yield* backgroundJobs.formCodes.ask(
    {
      jobId,
      formNumber,
      host: form.host,
      url: form.url,
      until: yield* untilOf(holdMillis),
    },
    askCodeText(form, holdMillis)
  );
  return "asks_code";
});

export const settleSend = (
  services: SettleServices,
  tapped: TappedForm,
  result: SendResult
) =>
  services.database.transaction(() =>
    Effect.gen(function* settleSendEffect(): Effect.fn.Return<
      SendOutcomeName,
      unknown
    > {
      const { forms } = services.backgroundJobs;
      if (result._tag === "AskAgain" || result._tag === "Changed") {
        return yield* settleWithNewCard(services, tapped, result);
      }
      if (result._tag === "Answered") {
        yield* forms.settleSend(tapped, result.answer, {
          kind: "form",
          text: sentTextOf(tapped.form, result.answer, result.lines),
        });
        return result.answer;
      }
      if (result._tag === "AsksCode") {
        return yield* askForCode(services, tapped, result.holdMillis);
      }
      if (result._tag === "CodeNotEntered") {
        yield* forms.settleSend(tapped, "unconfirmed", {
          kind: "form",
          text: codeNotEnteredText(tapped.form, result.why),
        });
        return "unconfirmed";
      }
      yield* forms.settleSend(tapped, "failed", {
        kind: "form",
        text: notSentTextOf(tapped.form, result),
      });
      return "failed";
    })
  );

export const nothingSentReason = "nothing was sent";

export const runOutcomeOfSend = (
  outcome: SendOutcomeName
): ApprovalRunOutcome => {
  switch (outcome) {
    case "confirmed":
    case "requested": {
      return { result: "executed", output: { outcome } };
    }
    case "asks_code":
    case "unconfirmed": {
      return { result: "unconfirmed" };
    }
    case "failed":
    case "changed":
    case "expired":
    case "withdrawn": {
      return { result: "failed", reason: nothingSentReason };
    }
    default: {
      return outcome satisfies never;
    }
  }
};
