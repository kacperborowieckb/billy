import { Option, Schema } from "effect";

import {
  holdsStoredActions,
  toolNamesOf,
} from "../approval/pending-approval.ts";
import type { PendingApproval } from "../approval/pending-approval.ts";
import { offerFormToolName } from "./form-tool-names.ts";

export const decodeFrozenForm = Schema.decodeUnknownOption(
  Schema.Struct({
    form: Schema.Int,
    option: Schema.Int,
    details: Schema.Array(Schema.String),
    until: Schema.String,
  })
);

export const isFormCard = (approval: PendingApproval) =>
  toolNamesOf(approval).includes(offerFormToolName);

export const isOpenFormCard = (approval: PendingApproval) =>
  isFormCard(approval) &&
  (approval.state === "draft" || approval.state === "pending");

export const jobOfFormCard = (approval: PendingApproval) =>
  isFormCard(approval) && approval.origin._tag === "BackgroundJobRun"
    ? approval.origin.jobId
    : undefined;

export const formNumbersOf = (approval: PendingApproval): readonly number[] =>
  holdsStoredActions(approval)
    ? [
        ...new Set(
          approval.proposal.choices.flatMap(({ actions }) =>
            actions
              .filter(({ toolName }) => toolName === offerFormToolName)
              .flatMap(({ frozenInput }) =>
                Option.toArray(decodeFrozenForm(frozenInput))
              )
              .map(({ form }) => form)
          )
        ),
      ]
    : [];
