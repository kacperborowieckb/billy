import { DeviceIdSchema, PairingCodeSchema } from "@repo/contracts/pairing";
import { Schema } from "effect";

import { callClasses } from "../approval/call-class.ts";
import { jobOrigins } from "../background-job/background-job-values.ts";
import { JobParentSchema } from "../background-job/job-parent.ts";
import { scriptFailureKinds } from "../code-mode/script-failure.ts";
import {
  costLimitWindows,
  LimitSettingSchema,
} from "../cost-limit/cost-limit-setting.ts";
import { LoadedToolsSchema } from "../deferred-tools/loaded-tools.ts";
import { deletionSteps } from "../directory/deletion-steps.ts";
import { ownerStatuses } from "../directory/directory-schema.ts";
import { inviteStates } from "../directory/invite-state.ts";
import { McpToolDefinitionSchema } from "../mcp/mcp-tool-copy.ts";
import {
  failedTurnKinds,
  failureKinds,
  startReasons,
} from "../personal-agent/storage-values.ts";
import { queryMissKinds } from "../routine/query-miss-kinds.ts";
import { newestTracesLimit } from "../tracing/newest-traces-limit.ts";
import { TracedValueSourcesSchema } from "../tracing/value-source-schema.ts";
import { CalendarDaySchema, IsoTimeSchema } from "./iso-time.ts";

export const AddOwnerRequestSchema = Schema.Struct({
  telegramUserId: Schema.optionalKey(
    Schema.Int.pipe(Schema.check(Schema.isGreaterThan(0)))
  ),
});

export const AddOwnerResponseSchema = Schema.Struct({
  ownerId: Schema.String,
  channelIdentity: Schema.NullOr(Schema.String),
  registration: Schema.Literals(["open", "closed"]),
});

export type AddOwnerResponse = typeof AddOwnerResponseSchema.Type;

const InviteNameSchema = Schema.Trim.pipe(
  Schema.check(Schema.isMinLength(1), Schema.isMaxLength(64))
);

export const AddInviteRequestSchema = Schema.Struct({
  friendLabel: InviteNameSchema,
  inviterName: InviteNameSchema,
});

export const AddInviteResponseSchema = Schema.Struct({
  inviteId: Schema.String,
  friendLabel: Schema.String,
  link: Schema.String,
  expiresAt: Schema.String,
});

export type AddInviteResponse = typeof AddInviteResponseSchema.Type;

export const InviteListSchema = Schema.Struct({
  invites: Schema.Array(
    Schema.Struct({
      inviteId: Schema.String,
      friendLabel: Schema.String,
      state: Schema.Literals(inviteStates),
      expiresAt: Schema.String,
      ownerId: Schema.NullOr(Schema.String),
      removal: Schema.NullOr(
        Schema.Struct({
          deleteAt: Schema.String,
          deletionStartedAt: Schema.NullOr(Schema.String),
          failedAttempts: Schema.Int,
          lastFailedStep: Schema.NullOr(Schema.Literals(deletionSteps)),
          lastFailedAt: Schema.NullOr(Schema.String),
        })
      ),
    })
  ),
});

export type InviteList = typeof InviteListSchema.Type;

export const InviteIdRequestSchema = Schema.Struct({
  inviteId: Schema.String.pipe(Schema.check(Schema.isMinLength(1))),
});

export const CancelledInviteSchema = Schema.Struct({
  cancelled: Schema.String,
});

export type CancelledInvite = typeof CancelledInviteSchema.Type;

export const RemovedFriendSchema = Schema.Struct({
  friendLabel: Schema.String,
  deleteAt: Schema.String,
  removalText: Schema.Literals(["sent", "not_sent", "sent_before"]),
});

export type RemovedFriend = typeof RemovedFriendSchema.Type;

export const RestoredFriendSchema = Schema.Struct({
  friendLabel: Schema.String,
});

export type RestoredFriend = typeof RestoredFriendSchema.Type;

export const AddMcpConnectionRequestSchema = Schema.Struct({
  ownerId: Schema.String.pipe(Schema.check(Schema.isMinLength(1))),
  catalogId: Schema.String.pipe(Schema.check(Schema.isMinLength(1))),
});

export const RefreshMcpConnectionResponseSchema = Schema.Struct({
  outcome: Schema.String,
  lastError: Schema.Unknown,
  tools: Schema.optionalKey(Schema.Array(McpToolDefinitionSchema)),
});

export const ListFailedTurnsRequestSchema = Schema.Struct({
  ownerId: Schema.String.pipe(Schema.check(Schema.isMinLength(1))),
  since: Schema.optionalKey(IsoTimeSchema),
});

const FailedTurnSchema = Schema.Struct({
  eventId: Schema.String,
  recordedAt: Schema.String,
  turnKind: Schema.NullOr(Schema.Literals(failedTurnKinds)),
  failureKind: Schema.NullOr(Schema.Literals(failureKinds)),
  httpStatus: Schema.NullOr(Schema.Int),
  modelId: Schema.NullOr(Schema.String),
  reason: Schema.String,
  traceIds: Schema.Array(Schema.Int),
});

export type FailedTurn = typeof FailedTurnSchema.Type;

export const ListFailedTurnsResponseSchema = Schema.Struct({
  failures: Schema.Array(FailedTurnSchema),
  truncated: Schema.Boolean,
});

export type ListFailedTurnsResponse = typeof ListFailedTurnsResponseSchema.Type;

export const QueryMissCountsRequestSchema = Schema.Struct({
  ownerId: Schema.String.pipe(Schema.check(Schema.isMinLength(1))),
});

const missCountFields = {
  count: Schema.Int,
  firstRecordedAt: Schema.String,
  lastRecordedAt: Schema.String,
};

export const QueryMissCountsResponseSchema = Schema.Struct({
  byKind: Schema.Array(
    Schema.Struct({ kind: Schema.Literals(queryMissKinds), ...missCountFields })
  ),
  byTracker: Schema.Array(
    Schema.Struct({
      trackerId: Schema.NullOr(Schema.String),
      ...missCountFields,
    })
  ),
});

export type QueryMissCountsResponse = typeof QueryMissCountsResponseSchema.Type;

export const FirstMessageSchema = Schema.Union([
  Schema.Struct({ state: Schema.Literal("waiting") }),
  Schema.Struct({ state: Schema.Literal("sent") }),
  Schema.Struct({
    state: Schema.Literal("failed"),
    failure: Schema.NullOr(FailedTurnSchema),
  }),
]);

export type FirstMessage = typeof FirstMessageSchema.Type;

export const AddClaimLinkRequestSchema = Schema.Struct({
  timeZone: Schema.optionalKey(Schema.String),
});

export type AddClaimLinkRequest = typeof AddClaimLinkRequestSchema.Type;

export const ClaimLinkSchema = Schema.Struct({
  link: Schema.String,
  expiresAt: Schema.String,
});

export type ClaimLink = typeof ClaimLinkSchema.Type;

export const ClaimSchema = Schema.Union([
  Schema.Struct({ state: Schema.Literal("no_link") }),
  Schema.Struct({
    state: Schema.Literals(["waiting", "expired"]),
    expiresAt: Schema.String,
  }),
  Schema.Struct({
    state: Schema.Literal("claimed"),
    ownerId: Schema.String,
    firstMessage: FirstMessageSchema,
  }),
  Schema.Struct({ state: Schema.Literal("owned_without_claim") }),
]);

export type Claim = typeof ClaimSchema.Type;

export const OwnerListSchema = Schema.Struct({
  owners: Schema.Array(
    Schema.Struct({
      ownerId: Schema.String,
      status: Schema.Literals(ownerStatuses),
    })
  ),
});

export type OwnerList = typeof OwnerListSchema.Type;

export const GoalsReportRequestSchema = Schema.Struct({
  ownerId: Schema.String.pipe(Schema.check(Schema.isMinLength(1))),
  release: IsoTimeSchema,
});

export const WakeReasonsRequestSchema = Schema.Struct({
  ownerId: Schema.String.pipe(Schema.check(Schema.isMinLength(1))),
  day: CalendarDaySchema,
});

export const ReadTraceRequestSchema = Schema.Struct({
  ownerId: Schema.String.pipe(Schema.check(Schema.isMinLength(1))),
  trace: Schema.NumberFromString.pipe(
    Schema.check(Schema.isInt(), Schema.isGreaterThan(0))
  ),
});

export const ListNewestTracesRequestSchema = Schema.Struct({
  ownerId: Schema.String.pipe(Schema.check(Schema.isMinLength(1))),
  since: Schema.optionalKey(IsoTimeSchema),
  last: Schema.optionalKey(
    Schema.NumberFromString.pipe(
      Schema.check(
        Schema.isInt(),
        Schema.isBetween({ minimum: 1, maximum: newestTracesLimit })
      )
    )
  ),
});

const TracedToolCallSkeletonSchema = Schema.Struct({
  name: Schema.String,
  deferred: Schema.optionalKey(Schema.Boolean),
  failed: Schema.Boolean,
  loadedTools: Schema.optionalKey(LoadedToolsSchema.fields.loaded),
  noMatchCount: Schema.optionalKey(Schema.Int),
  callClass: Schema.optionalKey(Schema.Literals(callClasses)),
  connection: Schema.optionalKey(Schema.String),
  tool: Schema.optionalKey(Schema.String),
  argumentNames: Schema.optionalKey(Schema.Array(Schema.String)),
  valueSources: Schema.optionalKey(TracedValueSourcesSchema),
  status: Schema.optionalKey(Schema.String),
  notice: Schema.optionalKey(Schema.String),
  waitsForApproval: Schema.optionalKey(Schema.Boolean),
  scriptFailure: Schema.optionalKey(Schema.Literals(scriptFailureKinds)),
  scriptReadTools: Schema.optionalKey(Schema.Array(Schema.String)),
  failure: Schema.optionalKey(Schema.String),
  invalidFields: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        field: Schema.String,
        problem: Schema.Literals(["missing", "invalid"]),
      })
    )
  ),
});

export const TraceSkeletonSchema = Schema.Struct({
  sequence: Schema.Int,
  recordedAt: Schema.String,
  eventId: Schema.String,
  task: Schema.String,
  result: Schema.String,
  jobId: Schema.optionalKey(Schema.String),
  part: Schema.optionalKey(Schema.Number),
  jobStart: Schema.optionalKey(Schema.Literals(jobOrigins)),
  parent: Schema.optionalKey(JobParentSchema),
  modelId: Schema.optionalKey(Schema.String),
  replied: Schema.optionalKey(Schema.Boolean),
  outcome: Schema.optionalKey(Schema.NullOr(Schema.String)),
  failureKind: Schema.optionalKey(Schema.NullOr(Schema.String)),
  mcpCalls: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        connection: Schema.String,
        tool: Schema.String,
        callClass: Schema.optionalKey(Schema.Literals(callClasses)),
        status: Schema.String,
      })
    )
  ),
  startReason: Schema.optionalKey(Schema.Literals(startReasons)),
  untrustedAfterTool: Schema.optionalKey(Schema.String),
  steps: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        step: Schema.Int,
        toolCalls: Schema.Array(TracedToolCallSkeletonSchema),
      })
    )
  ),
});

export type TraceSkeletonAnswer = typeof TraceSkeletonSchema.Type;

export const ListNewestTracesResponseSchema = Schema.Struct({
  traces: Schema.Array(TraceSkeletonSchema),
  truncated: Schema.Boolean,
});

export type ListNewestTracesResponse =
  typeof ListNewestTracesResponseSchema.Type;

export const DeliveryOfOwnerMessageRequestSchema = Schema.Struct({
  ownerId: Schema.String.pipe(Schema.check(Schema.isMinLength(1))),
  message: Schema.String.pipe(Schema.check(Schema.isMinLength(1))),
});

export const DeliveryOfOwnerMessageSchema = Schema.Struct({
  outcome: Schema.Literals(["pending", "replied", "reacted", "silent", "none"]),
  channelMessageIds: Schema.Array(Schema.String),
});

export type DeliveryOfOwnerMessage = typeof DeliveryOfOwnerMessageSchema.Type;

export const ReadCostLimitsRequestSchema = Schema.Struct({
  ownerId: Schema.String.pipe(Schema.check(Schema.isMinLength(1))),
});

export const SetCostLimitRequestSchema = Schema.Struct({
  ownerId: Schema.String.pipe(Schema.check(Schema.isMinLength(1))),
  window: Schema.Literals(costLimitWindows),
  limit: Schema.NullOr(LimitSettingSchema),
});

const CostLimitWindowStatusSchema = Schema.Struct({
  window: Schema.Literals(costLimitWindows),
  limit: LimitSettingSchema,
  source: Schema.Literals(["default", "operator"]),
  spentUsd: Schema.Number,
  windowStart: Schema.String,
  resetsAt: Schema.String,
  resetsAtText: Schema.String,
  warned: Schema.Boolean,
});

export const CostLimitsResponseSchema = Schema.Array(
  CostLimitWindowStatusSchema
);

export type CostLimitsResponse = typeof CostLimitsResponseSchema.Type;

export const AddPairingCodeRequestSchema = Schema.Struct({
  ownerId: Schema.String.pipe(Schema.check(Schema.isMinLength(1))),
});

export const PairingCodeResponseSchema = Schema.Struct({
  code: PairingCodeSchema,
  expiresAt: Schema.String,
});

export type PairingCodeResponse = typeof PairingCodeResponseSchema.Type;

export const RunningVersionSchema = Schema.Struct({
  commit: Schema.NullOr(Schema.String),
});

export type RunningVersion = typeof RunningVersionSchema.Type;

export const TelegramWebhookRemovalSchema = Schema.Struct({
  webhook: Schema.Literals(["removed", "not-set", "other-address"]),
});

export type TelegramWebhookRemoval = typeof TelegramWebhookRemovalSchema.Type;

export const SetTelegramWebhookRequestSchema = Schema.Struct({
  replaceOtherAddress: Schema.Boolean,
});

export const TelegramWebhookSettingSchema = Schema.Union([
  Schema.Struct({
    webhook: Schema.Literal("set"),
    botUsername: Schema.String,
  }),
  Schema.Struct({
    webhook: Schema.Literal("other-address"),
    address: Schema.String,
  }),
]);

export type TelegramWebhookSetting = typeof TelegramWebhookSettingSchema.Type;

export const ChromeStateSchema = Schema.Struct({
  chrome: Schema.Literals(["not-used", "ready"]),
});

export type ChromeState = typeof ChromeStateSchema.Type;

export const OperatorFailureSchema = Schema.Struct({ error: Schema.String });

export const ListDevicesRequestSchema = Schema.Struct({
  ownerId: Schema.String.pipe(Schema.check(Schema.isMinLength(1))),
});

export const OperatorRevokeDeviceRequestSchema = Schema.Struct({
  ownerId: Schema.String.pipe(Schema.check(Schema.isMinLength(1))),
  deviceId: DeviceIdSchema,
});

export const OperatorDeviceSchema = Schema.Struct({
  deviceId: DeviceIdSchema,
  deviceName: Schema.String,
  pairedAt: Schema.String,
});

export const OperatorDeviceListSchema = Schema.Struct({
  devices: Schema.Array(OperatorDeviceSchema),
});

export type OperatorDeviceList = typeof OperatorDeviceListSchema.Type;

export const OperatorRevokedDeviceSchema = Schema.Struct({
  revoked: DeviceIdSchema,
});

export type OperatorRevokedDevice = typeof OperatorRevokedDeviceSchema.Type;
