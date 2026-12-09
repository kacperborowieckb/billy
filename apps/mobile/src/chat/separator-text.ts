const twoDigits = (value: number) => String(value).padStart(2, "0");

const dayStart = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

const dayMillis = 24 * 60 * 60 * 1000;

export const separatorText = (at: Date, now: Date) => {
  const time = `${at.getHours()}:${twoDigits(at.getMinutes())}`;
  const daysAgo = Math.round((dayStart(now) - dayStart(at)) / dayMillis);
  if (daysAgo === 0) {
    return `Today ${time}`;
  }
  if (daysAgo === 1) {
    return `Yesterday ${time}`;
  }
  return `${at.getDate()}.${twoDigits(at.getMonth() + 1)}.${at.getFullYear()} ${time}`;
};
