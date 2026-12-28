import { Effect } from "effect";

import { approvalRequestOf } from "../approval/approval-request.ts";
import { expiryInstantAfter } from "../approval/draft-approval.ts";
import type { OfferedAction } from "../approval/offered-actions.ts";
import { PendingApprovals } from "../approval/pending-approvals.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { onboardingState } from "../onboarding/onboarding-state.ts";
import { voiceCard } from "../onboarding/voice-card.ts";
import { OwnerPreferences } from "../preferences/owner-preferences.ts";
import { Schedules } from "../schedule/schedules.ts";
import { isSettingsCallOf } from "../settings/settings-names.ts";
import type { SettingOp } from "../settings/settings-names.ts";
import { ownerChat } from "./owner-chat.ts";

const identityPresetOp: SettingOp = "identity_preset";

const presetOffer: OfferedAction = {
  storedText: identityPresetOp,
  isOffered: ({ toolName, frozenInput }) =>
    isSettingsCallOf(identityPresetOp, { toolName, input: frozenInput }),
};

const voiceCardRunId = "onboarding-voice-card";

export const isVoiceCardDue = Effect.gen(function* isVoiceCardDueEffect() {
  const { endedByEventId } = yield* onboardingState;
  if (endedByEventId === undefined) {
    return false;
  }
  const { source } = yield* (yield* OwnerPreferences).identityPreset;
  if (
    source !== "default" ||
    (yield* (yield* PendingApprovals).hasProposalWithAction(presetOffer))
  ) {
    return false;
  }
  const active = yield* (yield* Schedules).listActive;
  return !active.some(({ action }) => action._tag === "FirstLook");
});

export const sendVoiceCard = Effect.fnUntraced(function* sendVoiceCard({
  pendingApprovalExpiryMillis,
}: Pick<BehaviorConfig, "pendingApprovalExpiryMillis">) {
  const chat = yield* ownerChat;
  if (chat === undefined) {
    return;
  }
  const { channel, conversationId } = chat;
  const pendingApprovals = yield* PendingApprovals;
  const draft = yield* pendingApprovals.draftProposal({
    turnEventId: voiceCardRunId,
    toolCallId: voiceCardRunId,
    trustLevel: "owner",
    origin: { _tag: "SideSessionRun", runEventId: voiceCardRunId },
    expiresAt: yield* expiryInstantAfter(pendingApprovalExpiryMillis),
    proposal: voiceCard,
  });
  const sent = yield* channel.sendWithApprovals({
    conversationId,
    text: "",
    approvals: [approvalRequestOf(draft)],
  });
  if (sent._tag === "Confirmed") {
    yield* pendingApprovals.openDrafts({
      turnEventId: voiceCardRunId,
      channel: channel.name,
      approvalMessages: sent.approvalMessages,
      copy: sent.copy,
    });
  } else if (sent.mayBeInChat === true) {
    yield* pendingApprovals.openUnconfirmedDrafts(voiceCardRunId);
  } else {
    yield* pendingApprovals.dropDrafts(voiceCardRunId);
  }
  yield* (yield* Schedules).rearmWithoutFailing;
});

export const sendVoiceCardWhenDue = Effect.fnUntraced(
  function* sendVoiceCardWhenDue(
    behavior: Pick<BehaviorConfig, "pendingApprovalExpiryMillis">
  ) {
    if (yield* isVoiceCardDue) {
      yield* sendVoiceCard(behavior);
    }
  }
);
