import {
  env,
  runDurableObjectAlarm,
  runInDurableObject,
} from "cloudflare:test";
import { DateTime } from "effect";
import { beforeEach, expect, vi } from "vitest";

import { isSilencedPersonalAgent } from "./built-durable-objects.ts";
import { directoryOwnerIds, silenceOwnersSoFar } from "./earlier-owners.ts";
import {
  installFakeTimers,
  millisToNextTimer,
  uninstallFakeTimers,
} from "./fake-timers.ts";

const stepMillis = 100;
const realYieldMillis = 5;
const realAlarmCheckMillis = 10;
const realGraceMillis = 20;
const realDeadlineMillis = 10_000;
const sdkEarliestRearmMillis = 1;

const ringingOwners = new Set<string>();

const isDurableObjectReset = (error: unknown) =>
  ["abortAllDurableObjects", "deleteAllDurableObjects"].some((reset) =>
    String(error).includes(reset)
  );

const unlessReset = async <Value>(work: Promise<Value>) => {
  try {
    return await work;
  } catch (error) {
    if (!isDurableObjectReset(error)) {
      throw error;
    }
  }
};

const ring = async (ownerId: string) => {
  ringingOwners.add(ownerId);
  try {
    await unlessReset(
      runDurableObjectAlarm(env.PERSONAL_AGENT.getByName(ownerId))
    );
  } finally {
    ringingOwners.delete(ownerId);
  }
};

const isDueBetweenRuns = async (_: unknown, state: DurableObjectState) => {
  const alarmAt = await state.storage.getAlarm();
  if (alarmAt === null || alarmAt > Date.now() + sdkEarliestRearmMillis) {
    return false;
  }
  const running = state.storage.sql.exec(
    "SELECT 1 FROM cf_agents_jobs WHERE running = 1"
  );
  return running.toArray().length === 0;
};

const ringWhenDue = async (ownerId: string) => {
  const isDue = await unlessReset(
    runInDurableObject(env.PERSONAL_AGENT.getByName(ownerId), isDueBetweenRuns)
  );
  if (isDue && !ringingOwners.has(ownerId)) {
    void ring(ownerId);
  }
};

const ringDueAlarms = async () => {
  const owners = (await unlessReset(directoryOwnerIds())) ?? [];
  await Promise.all(
    owners
      .filter(
        (ownerId) =>
          !(isSilencedPersonalAgent(ownerId) || ringingOwners.has(ownerId))
      )
      .map(ringWhenDue)
  );
};

const ringDueAlarmsUntil = async (stop: AbortSignal): Promise<void> => {
  if (stop.aborted) {
    return;
  }
  await ringDueAlarms();
  await scheduler.wait(realAlarmCheckMillis);
  await ringDueAlarmsUntil(stop);
};

const setClockToTomorrowMorning = () => {
  const tomorrow = DateTime.add(DateTime.nowUnsafe(), { days: 1 });
  const tomorrowMorning = DateTime.setPartsUtc(tomorrow, {
    hour: 10,
    minute: 0,
    second: 0,
    millisecond: 0,
  });
  vi.setSystemTime(DateTime.toEpochMillis(tomorrowMorning));
};

export const useFakeClock = () => {
  beforeEach(() => {
    setClockToTomorrowMorning();
    installFakeTimers();
    const stop = new AbortController();
    const ringing = ringDueAlarmsUntil(stop.signal);
    return async () => {
      stop.abort();
      try {
        await ringing;
        await silenceOwnersSoFar();
      } finally {
        uninstallFakeTimers();
      }
    };
  });
};

export const passTime = async (millis: number): Promise<void> => {
  const step = millisToNextTimer(Math.min(millis, stepMillis));
  vi.setSystemTime(Date.now() + step);
  await scheduler.wait(realYieldMillis);
  if (millis > step) {
    await passTime(millis - step);
  }
};

export const advanceUntil = <Value>(
  assertion: () => Value | Promise<Value>
) => {
  const startedAt = performance.now();
  return vi.waitFor(
    async () => {
      try {
        return await assertion();
      } catch (error) {
        if (performance.now() - startedAt >= realGraceMillis) {
          await passTime(stepMillis);
        }
        throw error;
      }
    },
    { interval: realYieldMillis, timeout: realDeadlineMillis }
  );
};

export const advanceWhile = async <Work>(
  work: Work
): Promise<Awaited<Work>> => {
  const pending = Promise.resolve(work);
  let settled = false;
  const watch = async () => {
    await Promise.allSettled([pending]);
    settled = true;
  };
  void watch();
  await advanceUntil(() => expect(settled).toBe(true));
  return await pending;
};
