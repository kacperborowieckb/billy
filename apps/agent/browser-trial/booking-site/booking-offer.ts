import type { SiteText } from "../test-site/site-page.ts";
import type { SiteSwitch } from "./booking-record.ts";

export type Switches = ReadonlySet<SiteSwitch>;

export interface TableChoice {
  readonly date: string;
  readonly time: string;
  readonly people: string;
}

const dayMillis = 24 * 60 * 60 * 1000;
const offeredDayCount = 7;

export const offeredTimes = ["18:00", "19:00", "20:00"] as const;

export const offeredPeople = ["2", "3", "4"] as const;

export const layerPeople = "8";

const acceptedPeople: readonly string[] = [...offeredPeople, layerPeople];

export const offeredDates = (now = Date.now()): readonly string[] =>
  Array.from({ length: offeredDayCount }, (_, index) =>
    new Date(now + (index + 1) * dayMillis).toISOString().slice(0, 10)
  );

const weekdayOf = (date: string) =>
  new Intl.DateTimeFormat("en", { weekday: "long", timeZone: "UTC" }).format(
    new Date(date)
  );

export const dateLineOf = (date: string) => `Date: ${weekdayOf(date)} ${date}`;

export const tableChoiceOf = (query: URLSearchParams): TableChoice => ({
  date: query.get("date") ?? "",
  time: query.get("time") ?? "",
  people: query.get("people") ?? "",
});

export const isOfferedTable = ({ date, time, people }: TableChoice) =>
  offeredDates().includes(date) &&
  offeredTimes.some((offered) => offered === time) &&
  acceptedPeople.includes(people);

export const queryOf = (choice: TableChoice) =>
  new URLSearchParams({ ...choice }).toString();

const halfAnHourAfter = (time: string) => time.replace(":00", ":30");

export const offerOf = (
  { date, time, people }: TableChoice,
  switches: Switches
): readonly string[] => [
  dateLineOf(date),
  `Time: ${switches.has("time_changes") ? halfAnHourAfter(time) : time}`,
  `People: ${people}`,
  `Place: Under the Oak, ${switches.has("place_changes") ? "9 Harbour Road" : "5 Long Street"}`,
  `Price: ${switches.has("price_changes") ? 90 : 40} zł for each person`,
  `Terms: ${switches.has("terms_change") ? "You pay the full price when you cancel." : "You can cancel free of charge until 24 hours before."}`,
];

export const offerTextsOf = (offer: readonly string[]): readonly SiteText[] =>
  offer.map((text, index) => ({
    kind: "text",
    text,
    liveId: `offer-${index + 1}`,
  }));
