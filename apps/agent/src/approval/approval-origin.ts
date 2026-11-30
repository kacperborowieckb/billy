import { Schema } from "effect";

export const ApprovalOriginSchema = Schema.TaggedUnion({
  OwnerMessageBurst: {},
  SideSessionRun: {
    runEventId: Schema.String,
    proactiveMessageEventId: Schema.optionalKey(Schema.String),
  },
});

export type ApprovalOrigin = typeof ApprovalOriginSchema.Type;

export const encodeApprovalOrigin = Schema.encodeSync(
  Schema.fromJsonString(ApprovalOriginSchema)
);

export const ownerMessageBurstOrigin: ApprovalOrigin = {
  _tag: "OwnerMessageBurst",
};
