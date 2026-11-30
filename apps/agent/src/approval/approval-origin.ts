import { Schema } from "effect";

export const ApprovalOriginSchema = Schema.TaggedUnion({
  OwnerMessageBurst: {},
  SideSessionRun: {
    runEventId: Schema.String,
    proactiveMessageEventId: Schema.optionalKey(Schema.String),
  },
});

export type ApprovalOrigin = typeof ApprovalOriginSchema.Type;

export type SideSessionRunOrigin = Extract<
  ApprovalOrigin,
  { readonly _tag: "SideSessionRun" }
>;

interface OriginOfDraft {
  readonly origin: ApprovalOrigin;
  readonly turnEventId: string;
}

export const sideSessionRunThatDrafted = ({
  origin,
  turnEventId,
}: OriginOfDraft) =>
  origin._tag === "SideSessionRun" && origin.runEventId === turnEventId
    ? origin
    : undefined;

export const proactiveMessageOfProposal = (draft: OriginOfDraft) =>
  sideSessionRunThatDrafted(draft)?.proactiveMessageEventId;

export const encodeApprovalOrigin = Schema.encodeSync(
  Schema.fromJsonString(ApprovalOriginSchema)
);

export const ownerMessageBurstOrigin: ApprovalOrigin = {
  _tag: "OwnerMessageBurst",
};
