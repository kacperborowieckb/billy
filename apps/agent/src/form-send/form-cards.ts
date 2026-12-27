import { DateTime, Effect, Option, Schema } from "effect";

import type { ApprovalRunOutcome } from "../approval/approval-answering.ts";
import {
  holdsStoredActions,
  isChoiceProposal,
  selectedChoiceOf,
} from "../approval/pending-approval.ts";
import type {
  ApprovedToolCall,
  PendingApproval,
} from "../approval/pending-approval.ts";
import { PendingApprovals } from "../approval/pending-approvals.ts";
import type { DraftApproval } from "../approval/pending-approvals.ts";
import { toolNamesOfOffer } from "../approval/proposal.ts";
import { BackgroundJobs } from "../background-job/background-jobs.ts";
import { ContactDetails } from "../contact-details/contact-details.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { offerFormToolName } from "./form-tool-names.ts";
import { settleLostSend, tappedFormOf } from "./run-tapped-send.ts";
import type { FrozenSend } from "./run-tapped-send.ts";
import { expiredTextOf } from "./send-texts.ts";
import { runOutcomeOfSend } from "./settle-send.ts";

const decodeFrozenForm = Schema.decodeUnknownOption(
  Schema.Struct({
    form: Schema.Int,
    option: Schema.Int,
    details: Schema.Array(Schema.String),
    until: Schema.String,
  })
);

export const holdsFormCard = (drafts: readonly DraftApproval[]) =>
  drafts.some(
    ({ proposal }) =>
      proposal !== undefined &&
      toolNamesOfOffer(proposal).includes(offerFormToolName)
  );

const frozenSendOf = (
  { origin, trustLevel }: PendingApproval,
  { toolName, frozenInput }: Pick<ApprovedToolCall, "toolName" | "frozenInput">
): Option.Option<FrozenSend> =>
  origin._tag === "BackgroundJobRun" && toolName === offerFormToolName
    ? Option.map(
        decodeFrozenForm(frozenInput),
        ({ form, option, details, until }) => ({
          jobId: origin.jobId,
          stepNumber: origin.stepNumber,
          formNumber: form,
          option,
          details,
          until: DateTime.makeUnsafe(until),
          trustLevel,
        })
      )
    : Option.none();

const settleServices = Effect.gen(function* settleServicesEffect() {
  return {
    database: (yield* AgentStorage).database,
    backgroundJobs: yield* BackgroundJobs,
    contactDetails: yield* ContactDetails,
    draftProposal: (yield* PendingApprovals).draftProposal,
  };
});

const unconfirmedRun: ApprovalRunOutcome = { result: "unconfirmed" };

export const lostRunOutcomeOf = Effect.fnUntraced(function* lostRunOutcomeOf(
  approval: PendingApproval,
  call: ApprovedToolCall | undefined
) {
  const send =
    call === undefined ? Option.none() : frozenSendOf(approval, call);
  return Option.isNone(send)
    ? unconfirmedRun
    : runOutcomeOfSend(
        yield* settleLostSend(yield* settleServices, send.value)
      );
});

export const settleExpiredFormCard = Effect.fnUntraced(
  function* settleExpiredFormCard(approval: PendingApproval) {
    const action =
      holdsStoredActions(approval) &&
      isChoiceProposal(approval) &&
      selectedChoiceOf(approval) === undefined
        ? approval.proposal.choices[0]?.actions[0]
        : undefined;
    const send =
      action === undefined ? Option.none() : frozenSendOf(approval, action);
    if (Option.isNone(send)) {
      return;
    }
    const services = yield* settleServices;
    const found = yield* tappedFormOf(services, send.value);
    if (found !== undefined && found.row.sendOutcome === null) {
      yield* services.backgroundJobs.forms.settleSend(send.value, "expired", {
        kind: "form",
        text: expiredTextOf(found.tapped.form),
      });
    }
  }
);
