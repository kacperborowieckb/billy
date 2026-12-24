import { vi } from "vitest";

const hourMillis = 60 * 60 * 1000;

const warsawHourOf = (millis: number) =>
  Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Warsaw",
      hour: "numeric",
      hourCycle: "h23",
    }).format(millis)
  );

export const startAtNextWarsawMorning = () => {
  const now = Date.now();
  const hoursAhead = Array.from({ length: 24 }, (_, hour) => hour + 1).find(
    (hour) => warsawHourOf(now + hour * hourMillis) === 9
  );
  vi.setSystemTime(now + (hoursAhead ?? 0) * hourMillis);
};
