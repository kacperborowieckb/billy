import { Effect } from "effect";

import { deskAt } from "../browser-trial/booking-site/booking-desk.ts";
import { bookingSiteHosts } from "../browser-trial/booking-site/booking-pages.ts";
import type {
  BookingRecord,
  SiteSwitch,
} from "../browser-trial/booking-site/booking-record.ts";
import { startBookingSite } from "./booking-site-server.ts";
import { realWeb, startLocalChromes } from "./local-chrome.ts";

export const chromeSites = ["booking-site", "web"] as const;

export type ChromeSites = (typeof chromeSites)[number];

const main = "control/local-chrome-worker.ts";

const turnsOnNothing = (_name: SiteSwitch) => Effect.void;

const receivedLines = ({ forms, requests }: BookingRecord) => {
  const withData = requests.filter(({ method }) => method !== "GET");
  return [
    `The booking site received ${requests.length} requests, ${withData.length} of them with data, and ${forms.length} forms`,
    ...withData.map(
      ({ method, host, path, values }) =>
        `  ${method} ${host}${path} ${JSON.stringify(values)}`
    ),
  ];
};

export const startRequestChrome = Effect.fnUntraced(
  function* startRequestChrome(
    sites: ChromeSites | undefined,
    switches: readonly SiteSwitch[] = []
  ) {
    if (sites === undefined) {
      return {
        worker: {},
        vars: {},
        turnOn: turnsOnNothing,
        lines: Effect.succeed([]),
      };
    }
    if (sites === "web") {
      return {
        worker: { main },
        vars: { LOCAL_CHROMES_URL: yield* startLocalChromes(realWeb) },
        turnOn: turnsOnNothing,
        lines: Effect.succeed([]),
      };
    }
    const { port, deskUrl } = yield* startBookingSite();
    const desk = deskAt(deskUrl);
    yield* Effect.forEach(switches, desk.turnOn);
    return {
      worker: { main },
      vars: {
        LOCAL_CHROMES_URL: yield* startLocalChromes({
          hosts: bookingSiteHosts,
          port,
        }),
      },
      turnOn: desk.turnOn,
      lines: Effect.map(desk.record, receivedLines),
    };
  }
);
