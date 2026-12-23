import { Option } from "effect";

import { appChannelName } from "../channels/app/mobile-channel.ts";
import type { ChannelName } from "../channels/channel-name.ts";
import type { ApprovalAnswered, Event, OwnerMessage } from "../event.ts";
import type { ReceivedFile } from "../file/received-file.ts";
import {
  ownWorkModeAskedBy,
  ownWorkModeOfCommand,
} from "../own-work/own-work-request.ts";
import { showTypingOnce } from "./acknowledge.ts";
import { inChannel } from "./channel-of-event.ts";
import {
  confirmOwnWorkCommand,
  followOwnWorkChange,
} from "./own-work-control.ts";
import type { AgentWork } from "./personal-agent-layer.ts";

export type StoreConfirmation = "stored" | "access_ended";

export interface ReceivingAgent {
  readonly store: () => Promise<boolean>;
  readonly run: (work: AgentWork) => Promise<void>;
  readonly runInBackground: (work: AgentWork) => void;
  readonly acknowledgePress: (press: ApprovalAnswered) => void;
  readonly rearmSchedules: () => Promise<void>;
  readonly queueTurnWhenDue: () => Promise<{
    readonly dueBurstChannels: readonly ChannelName[];
  }>;
  readonly typingRepeatMillis: number;
}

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
      showTypingOnce(message.conversationId, agent.typingRepeatMillis).pipe(
        inChannel(message.channel)
      )
    );
  }
};

export const receiveInAgent = async (
  agent: ReceivingAgent,
  event: Event,
  file: ReceivedFile | undefined
): Promise<StoreConfirmation> => {
  const isNew = await agent.store();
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
