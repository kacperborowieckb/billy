import { Option } from "effect";
import type { Effect } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { appChannelName } from "../channels/app/mobile-channel.ts";
import type { ChannelName } from "../channels/channel-name.ts";
import type { ApprovalAnswered, Event, OwnerMessage } from "../event.ts";
import { confirmFeedback } from "../feedback/confirm-feedback.ts";
import { withoutFeedback } from "../feedback/sent-feedback.ts";
import type { ReceivedFile } from "../file/received-file.ts";
import { enterOwnerCode, withoutOwnerCode } from "../form-send/owner-code.ts";
import type { TakenCode } from "../form-send/owner-code.ts";
import {
  ownWorkModeAskedBy,
  ownWorkModeOfCommand,
} from "../own-work/own-work-request.ts";
import type { OwnerId } from "../owner-id.ts";
import { showTypingOnce, whileAcknowledging } from "./acknowledge.ts";
import { inChannel } from "./channel-of-event.ts";
import {
  confirmOwnWorkCommand,
  followOwnWorkChange,
} from "./own-work-control.ts";
import type {
  AgentWork,
  PersonalAgentServices,
} from "./personal-agent-layer.ts";
import { receiveMessage } from "./receive-file-message.ts";

export type StoreConfirmation = "stored" | "access_ended";

export interface ReceivingAgent {
  readonly ownerId: OwnerId;
  readonly behavior: BehaviorConfig;
  readonly runForValue: <Value>(
    work: Effect.Effect<Value, unknown, PersonalAgentServices>
  ) => Promise<Value>;
  readonly run: (work: AgentWork) => Promise<void>;
  readonly runInBackground: (work: AgentWork) => void;
  readonly acknowledgePress: (press: ApprovalAnswered) => void;
  readonly rearmSchedules: () => Promise<void>;
  readonly queueTurnWhenDue: () => Promise<{
    readonly dueBurstChannels: readonly ChannelName[];
  }>;
}

const useCode = (
  agent: ReceivingAgent,
  { channel, conversationId }: OwnerMessage,
  taken: TakenCode
) =>
  agent.runInBackground(
    enterOwnerCode(agent.behavior, taken).pipe(
      whileAcknowledging(conversationId, agent.behavior.typingRepeatMillis),
      inChannel(channel)
    )
  );

const receiveOwnerMessage = async (
  agent: ReceivingAgent,
  message: OwnerMessage,
  { isNew, hasFile }: { readonly isNew: boolean; readonly hasFile: boolean }
) => {
  await agent.rearmSchedules();
  const mode = hasFile ? Option.none() : ownWorkModeOfCommand(message);
  if (Option.isSome(mode)) {
    if (isNew) {
      await agent.run(confirmOwnWorkCommand(message, mode.value));
    }
    await agent.queueTurnWhenDue();
    return;
  }
  const { dueBurstChannels } = await agent.queueTurnWhenDue();
  if (
    (isNew || message.channel !== appChannelName) &&
    !dueBurstChannels.includes(message.channel)
  ) {
    agent.runInBackground(
      showTypingOnce(
        message.conversationId,
        agent.behavior.typingRepeatMillis
      ).pipe(inChannel(message.channel))
    );
  }
};

export const receiveInAgent = async (
  agent: ReceivingAgent,
  received: Event,
  file: ReceivedFile | undefined
): Promise<StoreConfirmation> => {
  const {
    event: withoutCode,
    isOnlyCode,
    taken,
  } = await agent.runForValue(withoutOwnerCode(agent.behavior, received));
  const { event, feedback } =
    file === undefined && taken === undefined
      ? await agent.runForValue(withoutFeedback(withoutCode))
      : { event: withoutCode, feedback: undefined };
  const isHandledByCode =
    (isOnlyCode || feedback !== undefined) && file === undefined;
  const isNew = await agent.runForValue(
    receiveMessage(agent.ownerId, {
      event,
      file,
      isHandledByCode,
      feedback,
    })
  );
  if (isNew && taken !== undefined && event._tag === "OwnerMessage") {
    useCode(agent, event, taken);
  }
  if (isNew && feedback !== undefined && event._tag === "OwnerMessage") {
    await agent.run(confirmFeedback(event, feedback));
  }
  if (isHandledByCode) {
    await agent.rearmSchedules();
    await agent.queueTurnWhenDue();
    return "stored";
  }
  if (file === undefined && Option.isSome(ownWorkModeAskedBy(event))) {
    agent.runInBackground(followOwnWorkChange);
  }
  if (event._tag === "OwnerMessage") {
    await receiveOwnerMessage(agent, event, {
      isNew,
      hasFile: file !== undefined,
    });
    return "stored";
  }
  if (event._tag === "ApprovalAnswered") {
    agent.acknowledgePress(event);
  }
  await agent.queueTurnWhenDue();
  return "stored";
};
