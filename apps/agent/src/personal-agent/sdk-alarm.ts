import { DateTime, Option } from "effect";

export const alarmCallback = "fireDueSchedules";

export const alarmOptions = { retry: { maxAttempts: 3 } } as const;

interface ScheduledCallback {
  readonly id: string;
  readonly callback: string;
  readonly time: number;
}

export interface SdkAlarm {
  readonly scheduled: () => Promise<readonly ScheduledCallback[]>;
  readonly cancel: (scheduleId: string) => Promise<unknown>;
  readonly arm: (at: Date) => Promise<unknown>;
}

export const moveSdkAlarm = async (
  dueAt: Option.Option<DateTime.Utc>,
  sdk: SdkAlarm
) => {
  const scheduled = await sdk.scheduled();
  const armed = scheduled.filter(({ callback }) => callback === alarmCallback);
  const dueSeconds = dueAt.pipe(
    Option.map((instant) => Math.ceil(DateTime.toEpochMillis(instant) / 1000))
  );
  const [only] = armed;
  if (
    armed.length === 1 &&
    only !== undefined &&
    Option.contains(dueSeconds, only.time)
  ) {
    return;
  }
  await Promise.all(armed.map((schedule) => sdk.cancel(schedule.id)));
  if (Option.isSome(dueSeconds)) {
    await sdk.arm(new Date(dueSeconds.value * 1000));
  }
};
