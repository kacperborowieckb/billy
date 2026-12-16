import { Effect } from "effect";

import type { OwnerId } from "../owner-id.ts";
import {
  accessEndedReason,
  dataDeletedReason,
} from "../personal-agent/owner-access-port.ts";
import { personalAgentFor } from "../personal-agent/personal-agent.ts";

const untilAborted = async (reason: string, work: PromiseLike<void>) => {
  try {
    await work;
  } catch (error) {
    if (!String(error).includes(reason)) {
      throw error;
    }
  }
};

export const stopPersonalAgent = (env: Env, ownerId: OwnerId) =>
  Effect.tryPromise(async () => {
    const running = await personalAgentFor(env.PERSONAL_AGENT, ownerId);
    await running.ownerAccess().end();
    await untilAborted(
      accessEndedReason,
      running.ownerAccess().abortRunningWork()
    );
    const stopped = await personalAgentFor(env.PERSONAL_AGENT, ownerId);
    await stopped.ownerAccess().stopBackgroundJobs();
  });

export const restorePersonalAgent = (env: Env, ownerId: OwnerId) =>
  Effect.tryPromise(async () => {
    const agent = await personalAgentFor(env.PERSONAL_AGENT, ownerId);
    await agent.ownerAccess().restore();
  });

export const deletePersonalAgent = (env: Env, ownerId: OwnerId) =>
  Effect.tryPromise(async () => {
    const agent = await personalAgentFor(env.PERSONAL_AGENT, ownerId);
    await untilAborted(
      dataDeletedReason,
      agent.ownerAccess().deleteOwnerData()
    );
  });
