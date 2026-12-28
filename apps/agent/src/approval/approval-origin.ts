import { Schema } from "effect";

export const ApprovalOriginSchema = Schema.TaggedUnion({
  OwnerMessageBurst: {},
  SideSessionRun: {
    runEventId: Schema.String,
    proactiveMessageEventId: Schema.optionalKey(Schema.String),
    ofFirstLook: Schema.optionalKey(Schema.Literal(true)),
  },
  BackgroundJobRun: {
    jobId: Schema.String,
    stepNumber: Schema.Number,
  },
});

export type ApprovalOrigin = typeof ApprovalOriginSchema.Type;

export type SideSessionRunOrigin = Extract<
  ApprovalOrigin,
  { readonly _tag: "SideSessionRun" }
>;

export type BackgroundJobRunOrigin = Extract<
  ApprovalOrigin,
  { readonly _tag: "BackgroundJobRun" }
>;

export const backgroundJobRunOrigin = (
  jobId: string,
  stepNumber: number
): BackgroundJobRunOrigin => ({ _tag: "BackgroundJobRun", jobId, stepNumber });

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

export const isOfFirstLook = ({ origin }: Pick<OriginOfDraft, "origin">) =>
  origin._tag === "SideSessionRun" && origin.ofFirstLook === true;

export const encodeApprovalOrigin = Schema.encodeSync(
  Schema.fromJsonString(ApprovalOriginSchema)
);

export const ownerMessageBurstOrigin: ApprovalOrigin = {
  _tag: "OwnerMessageBurst",
};
