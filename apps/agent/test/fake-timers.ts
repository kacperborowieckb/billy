import { vi } from "vitest";

interface PendingTimer {
  readonly dueAt: number;
  readonly poll: number;
}

const realPollMillis = 1;
const maxPollsBehindAnEarlierTimer = 20;

const realSetTimeout = globalThis.setTimeout.bind(globalThis);
const realClearTimeout = globalThis.clearTimeout.bind(globalThis);

const pendingTimers = new Map<number, PendingTimer>();
let lastTimerId = 0;
let installation = 0;

const isAheadInLine = (timerId: number, dueAt: number) =>
  [...pendingTimers].some(
    ([otherId, other]) =>
      other.dueAt < dueAt || (other.dueAt === dueAt && otherId > timerId)
  );

const setTimeoutInOwnContext = (
  task: (...values: unknown[]) => void,
  millis = 0,
  ...values: unknown[]
) => {
  const installedAs = installation;
  const dueAt = Date.now() + millis;
  lastTimerId -= 1;
  const timerId = lastTimerId;
  let pollsBehind = 0;
  const waitsForItsTurn = () => {
    if (
      pollsBehind >= maxPollsBehindAnEarlierTimer ||
      !isAheadInLine(timerId, dueAt)
    ) {
      return false;
    }
    pollsBehind += 1;
    return true;
  };
  const schedulePoll = (delayMillis: number) => {
    pendingTimers.set(timerId, {
      dueAt,
      poll: realSetTimeout(poll, delayMillis),
    });
  };
  const poll = () => {
    if (installedAs !== installation) {
      return;
    }
    if (Date.now() < dueAt || waitsForItsTurn()) {
      schedulePoll(realPollMillis);
      return;
    }
    pendingTimers.delete(timerId);
    task(...values);
  };
  schedulePoll(0);
  return timerId;
};

const clearTimeoutInOwnContext = (timerId: number | null = null) => {
  const pending = timerId === null ? undefined : pendingTimers.get(timerId);
  if (timerId === null || pending === undefined) {
    realClearTimeout(timerId);
    return;
  }
  pendingTimers.delete(timerId);
  realClearTimeout(pending.poll);
};

export const millisToNextTimer = (limitMillis: number) => {
  const now = Date.now();
  const upcoming = [...pendingTimers.values()]
    .map((timer) => timer.dueAt - now)
    .filter((millis) => millis > 0);
  return Math.min(limitMillis, ...upcoming);
};

export const installFakeTimers = () => {
  vi.setSystemTime(Date.now());
  vi.stubGlobal("setTimeout", setTimeoutInOwnContext);
  vi.stubGlobal("clearTimeout", clearTimeoutInOwnContext);
};

export const uninstallFakeTimers = () => {
  installation += 1;
  pendingTimers.clear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
};
