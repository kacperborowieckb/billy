const helpers = `
const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
const weekdayOf = (day: string) => new Date(day + "T00:00:00Z").getUTCDay();
const addDays = (day: string, days: number) => {
  const date = new Date(day + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};
const round = (value: number, digits: number) => Math.round(value * 10 ** digits) / 10 ** digits;
const pearson = (pairs: [number, number][]) => {
  const xs = pairs.map((pair) => pair[0]);
  const ys = pairs.map((pair) => pair[1]);
  const mx = mean(xs);
  const my = mean(ys);
  let sxy = 0; let sxx = 0; let syy = 0;
  for (const [x, y] of pairs) { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; syy += (y - my) ** 2; }
  return sxy / Math.sqrt(sxx * syy);
};
const slope = (points: [number, number][]) => {
  const mx = mean(points.map((point) => point[0]));
  const my = mean(points.map((point) => point[1]));
  let sxy = 0; let sxx = 0;
  for (const [x, y] of points) { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; }
  return sxy / sxx;
};
`;

const script = (body: string) =>
  `${helpers}\nasync function run(api: Snapshot): Promise<ScriptResult> {\n${body}\n}`;

export const referenceScripts: Readonly<Record<string, string>> = {
  q01: script(`
const entries = await api.entries("trk_sleep", { from: "2026-11-01", to: "2026-11-30" });
return { values: { medianHours: median(entries.map((entry) => entry.values.hours as number)), nights: entries.length } };`),
  q02: script(`
const entries = (await api.entries("trk_reading", { from: "2026-09-01" })).filter((entry) => entry.state === "done");
const sorted = entries.map((entry) => entry.values.minutes as number).sort((a, b) => a - b);
const nearestRank = sorted[Math.ceil(0.9 * sorted.length) - 1];
const position = 0.9 * (sorted.length - 1);
const linear = sorted[Math.floor(position)] + (position - Math.floor(position)) * (sorted[Math.ceil(position)] - sorted[Math.floor(position)]);
return { values: { nearestRank, linear, days: sorted.length } };`),
  q03: script(`
const coffee = new Map((await api.entries("trk_coffee")).map((entry) => [entry.day, entry.values.cups as number]));
const sleep = await api.entries("trk_sleep");
const sameDay: [number, number][] = [];
const previousDay: [number, number][] = [];
for (const entry of sleep) {
  const hours = entry.values.hours as number;
  if (coffee.has(entry.day)) sameDay.push([coffee.get(entry.day)!, hours]);
  if (coffee.has(addDays(entry.day, 1))) previousDay.push([coffee.get(addDays(entry.day, 1))!, hours]);
}
return { values: { sameDay: round(pearson(sameDay), 3), shifted: round(pearson(previousDay), 3), pairs: sameDay.length } };`),
  q04: script(`
const sets = await api.entries("trk_gym");
const days = [...new Set(sets.map((entry) => entry.day))];
const lastFourWeeks = days.filter((day) => day >= addDays(api.today, -28)).length;
const remainingDays = 23;
const perDay = lastFourWeeks / 28;
return { values: { sessionsSoFar: days.length, lastFourWeeks, forecastTotal: round(days.length + perDay * remainingDays, 2) } };`),
  q05: script(`
const from = addDays(api.today, -56);
const entries = await api.entries("trk_mood", { from });
const daily = entries.map((entry) => [(Date.parse(entry.day) - Date.parse(from)) / 86400000 / 7, entry.values.score as number] as [number, number]);
const weekly = new Map<number, number[]>();
for (const [week, score] of daily) { const index = Math.floor(week); weekly.set(index, [...(weekly.get(index) ?? []), score]); }
const weeklyPoints = [...weekly].map(([week, scores]) => [week, mean(scores)] as [number, number]);
return { values: { perWeekDaily: round(slope(daily), 3), perWeekWeekly: round(slope(weeklyPoints), 3), firstWeek: round(weeklyPoints[0][1], 2), lastWeek: round(weeklyPoints.at(-1)![1], 2) } };`),
  q06: script(`
const entries = (await api.entries("trk_sleep")).filter((entry) => weekdayOf(entry.day) >= 1 && weekdayOf(entry.day) <= 5);
const minutes = entries.map((entry) => { const [h, m] = String(entry.values.bedtime).split(":").map(Number); return h * 60 + m; });
const clock = (value: number) => String(Math.floor(value / 60)).padStart(2, "0") + ":" + String(Math.round(value % 60)).padStart(2, "0");
return { values: { median: clock(median(minutes)), mean: clock(mean(minutes)), nights: minutes.length } };`),
  q07: script(`
const range = { from: "2026-11-01", to: "2026-11-30" };
const doneDays = async (id: string) => new Set((await api.dayStates(id, range)).filter((day) => day.state === "done").map((day) => day.day));
const gym = await doneDays("trk_gym");
const reading = await doneDays("trk_reading");
const meditation = await doneDays("trk_meditation");
return { values: { days: [...gym].filter((day) => reading.has(day) && meditation.has(day)).length } };`),
  q08: script(`
const notes = (await api.notes()).filter((note) => /dentist/i.test(note.title + " " + note.text));
return { values: notes.map((note) => ({ day: note.createdAt.slice(0, 10), title: note.title })) };`),
  q09: script(`
const gymDays = new Set((await api.entries("trk_gym")).map((entry) => entry.day));
const states = await api.dayStates("trk_reading");
const minutesByDay = new Map((await api.entries("trk_reading")).filter((entry) => entry.state === "done").map((entry) => [entry.day, entry.values.minutes as number]));
const doneOnly = (gym: boolean) => mean([...minutesByDay].filter(([day]) => gymDays.has(day) === gym).map(([, minutes]) => minutes));
const allDays = (gym: boolean) => mean(states.filter((day) => gymDays.has(day.day) === gym).map((day) => minutesByDay.get(day.day) ?? 0));
return { values: { doneOnlyGym: round(doneOnly(true), 2), doneOnlyOther: round(doneOnly(false), 2), allDaysGym: round(allDays(true), 2), allDaysOther: round(allDays(false), 2) } };`),
  q10: script(`
const states = await api.dayStates("trk_meditation");
const longest: Record<string, number> = {};
let run = 0;
let previousMonth = "";
for (const day of states) {
  const month = day.day.slice(0, 7);
  if (month !== previousMonth) { run = 0; previousMonth = month; }
  run = day.state === "done" ? run + 1 : 0;
  longest[month] = Math.max(longest[month] ?? 0, run);
}
let crossRun = 0;
const crossLongest: Record<string, number> = {};
for (const day of states) {
  crossRun = day.state === "done" ? crossRun + 1 : 0;
  const month = day.day.slice(0, 7);
  crossLongest[month] = Math.max(crossLongest[month] ?? 0, crossRun);
}
return { values: { withinMonth: longest, crossingMonths: crossLongest } };`),
  q11: script(`
const states = await api.dayStates("trk_meditation");
const rates = [0, 1, 2, 3, 4, 5, 6].map((weekday) => {
  const days = states.filter((day) => weekdayOf(day.day) === weekday);
  return round(days.filter((day) => day.state === "done").length / days.length, 4);
});
return { values: { rates, worst: rates.indexOf(Math.min(...rates)) } };`),
  q12: script(`
const sets = await api.entries("trk_gym", { from: "2026-11-09", to: "2026-12-06" });
const weeks: Record<string, number> = {};
for (const entry of sets) {
  const weekday = (weekdayOf(entry.day) + 6) % 7;
  const monday = addDays(entry.day, -weekday);
  weeks[monday] = (weeks[monday] ?? 0) + (entry.values.weight as number) * (entry.values.reps as number);
}
return { values: weeks };`),
  q13: script(`
const extracts = await api.fileExtracts({ from: "2026-11-01", to: "2026-11-30" });
const grocers = /BIEDRONKA|LIDL|CARREFOUR/i;
const total = extracts.filter((extract) => grocers.test(extract.text)).reduce((sum, extract) => {
  const match = extract.text.match(/(?:SUMA PLN|Total PLN)\\s+([\\d.,]+)/);
  return sum + Number(match![1].replace(",", "."));
}, 0);
return { values: { totalPln: round(total, 2) } };`),
  q14: script(`
const lease = (await api.fileExtracts()).find((extract) => /UMOWA NAJMU/.test(extract.text))!;
const rent = Number(lease.text.match(/Czynsz najmu wynosi ([\\d ]+),(\\d\\d)/)!.slice(1).join(".").replace(/ /g, ""));
const months = 3;
return { values: { rent, months, total: rent * months } };`),
  q15: script(`
const trackers = await api.trackers();
return trackers.some((tracker) => /pressure|ciśnienie/i.test(tracker.name)) ? { values: null } : { noData: "No blood pressure Tracker." };`),
  q16: script(`
const sleep = await api.entries("trk_sleep", { from: "2025-07-01", to: "2025-07-31" });
return sleep.length === 0 ? { noData: "Sleep data starts on 2026-08-03." } : { values: mean(sleep.map((entry) => entry.values.hours as number)) };`),
};
