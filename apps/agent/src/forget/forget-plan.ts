import { Effect, Schema } from "effect";

import { contactDetailNames } from "../contact-details/contact-detail-names.ts";
import { sha256Hex } from "../sha256-hex.ts";

const IdsSchema = Schema.Array(Schema.String);

const StoreRowsSchema = Schema.Struct({
  store: Schema.String,
  rowIds: Schema.Array(Schema.Int),
});

export const ForgetScopeSchema = Schema.Struct({
  noteIds: IdsSchema,
  profileEntryIds: IdsSchema,
  contactDetailIds: IdsSchema.pipe(
    Schema.withDecodingDefaultKey(Effect.succeed([]))
  ),
  routineIds: IdsSchema.pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
  fileIds: IdsSchema.pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
  triggerIds: IdsSchema.pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
  goalPlanIds: IdsSchema.pipe(
    Schema.withDecodingDefaultKey(Effect.succeed([]))
  ),
  trackerEntryIds: IdsSchema.pipe(
    Schema.withDecodingDefaultKey(Effect.succeed([]))
  ),
  pageIds: IdsSchema.pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
  changedPageIds: IdsSchema.pipe(
    Schema.withDecodingDefaultKey(Effect.succeed([]))
  ),
  pageFileIds: IdsSchema.pipe(
    Schema.withDecodingDefaultKey(Effect.succeed([]))
  ),
  jobIds: IdsSchema.pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
  scheduleIds: IdsSchema,
  cancelledScheduleIds: IdsSchema,
  pendingApprovalIds: IdsSchema,
  pendingEventIds: IdsSchema,
  turnEventIds: IdsSchema,
  storeRows: Schema.Array(StoreRowsSchema),
});

export type ForgetScope = typeof ForgetScopeSchema.Type;

export const recordIdsOf = (scope: ForgetScope) => [
  ...scope.noteIds,
  ...scope.profileEntryIds,
  ...scope.contactDetailIds,
  ...scope.routineIds,
  ...scope.scheduleIds,
  ...scope.fileIds,
  ...scope.trackerEntryIds,
  ...scope.triggerIds,
  ...scope.goalPlanIds,
  ...scope.pageIds,
  ...scope.pageFileIds,
];

const ForgetPickedSchema = Schema.Struct({
  noteIds: IdsSchema,
  profileEntryIds: IdsSchema,
  routineIds: IdsSchema,
  fileIds: IdsSchema,
  contactDetailNames: Schema.Array(Schema.Literals(contactDetailNames)).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed([]))
  ),
  triggerIds: IdsSchema.pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
  goalPlanIds: IdsSchema.pipe(
    Schema.withDecodingDefaultKey(Effect.succeed([]))
  ),
});

export type ForgetPicked = typeof ForgetPickedSchema.Type;

export const ForgetPlanSchema = Schema.Struct({
  forgetId: Schema.String,
  previewEventIds: IdsSchema,
  picked: Schema.optionalKey(ForgetPickedSchema),
  scope: ForgetScopeSchema,
});

export type ForgetPlan = typeof ForgetPlanSchema.Type;

export const pickedOf = ({ picked, scope }: ForgetPlan): ForgetPicked =>
  picked ?? { ...scope, contactDetailNames: [] };

export const encodeForgetPlan = Schema.encodeSync(
  Schema.fromJsonString(ForgetPlanSchema)
);

export const decodeForgetPlan = Schema.decodeUnknownSync(
  Schema.fromJsonString(ForgetPlanSchema)
);

const encodeScope = Schema.encodeSync(Schema.fromJsonString(ForgetScopeSchema));

export const forgetScopeHashOf = (scope: ForgetScope) =>
  sha256Hex(encodeScope(scope));

export const sameForgetScope = (
  planned: ForgetScope,
  rescanned: ForgetScope
): Effect.Effect<boolean> =>
  Effect.all([forgetScopeHashOf(planned), forgetScopeHashOf(rescanned)]).pipe(
    Effect.map(([plannedHash, rescannedHash]) => plannedHash === rescannedHash)
  );

export const maxPlannedNotes = 50;

export const maxPlannedTurns = 200;
