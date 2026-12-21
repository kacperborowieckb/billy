import { stops } from "./story";
import type { Sky, Stop, StopId } from "./story";

export const skies = [
  "river",
  "lake",
  "meadow",
  "pines",
  "night",
] as const satisfies readonly Sky[];

export type Closing = "columns" | "giant" | "ground";

export interface Version {
  label: string;
  path: string;
  tone: "light" | "dark";
  stops: readonly StopId[];
  notes: number;
  latestSky: Sky;
  lastClock: string;
  closing: Closing;
  closingPainting?: Sky;
  hasScenery: boolean;
  hasComposer: boolean;
  hasWalk: boolean;
  hasPromises: boolean;
}

const wholeDay = ["train", "money", "clinic", "trip", "wine", "dad"] as const;
const shortDay = ["train", "money", "clinic", "dad"] as const;

export const versions = {
  night: {
    label: "Night",
    path: "/",
    tone: "dark",
    stops: wholeDay,
    notes: 6,
    latestSky: "night",
    lastClock: "21:00",
    closing: "columns",
    closingPainting: "night",
    hasScenery: true,
    hasComposer: true,
    hasWalk: true,
    hasPromises: true,
  },
  dusk: {
    label: "Dusk",
    path: "/versions/dusk",
    tone: "light",
    stops: wholeDay,
    notes: 6,
    latestSky: "pines",
    lastClock: "20:45",
    closing: "columns",
    closingPainting: "pines",
    hasScenery: true,
    hasComposer: true,
    hasWalk: true,
    hasPromises: true,
  },
  daylight: {
    label: "Daylight",
    path: "/versions/daylight",
    tone: "light",
    stops: shortDay,
    notes: 4,
    latestSky: "meadow",
    lastClock: "18:30",
    closing: "giant",
    closingPainting: "lake",
    hasScenery: true,
    hasComposer: false,
    hasWalk: false,
    hasPromises: true,
  },
  paper: {
    label: "Paper",
    path: "/versions/paper",
    tone: "light",
    stops: shortDay,
    notes: 4,
    latestSky: "meadow",
    lastClock: "18:30",
    closing: "ground",
    hasScenery: false,
    hasComposer: false,
    hasWalk: false,
    hasPromises: false,
  },
} as const satisfies Record<string, Version>;

export type VersionName = keyof typeof versions;

export const versionNames = Object.keys(versions) as VersionName[];

export const versionNamed = (name = "night"): Version =>
  versions[name as VersionName] ?? versions.night;

const noLaterThan = (latest: Sky, sky: Sky) =>
  skies.indexOf(sky) > skies.indexOf(latest) ? latest : sky;

export const stopsOf = (version: Version): readonly Stop[] =>
  stops
    .filter(({ id }) => version.stops.includes(id))
    .map((stop, index, chosen) => ({
      ...stop,
      sky: noLaterThan(version.latestSky, stop.sky),
      clock: index === chosen.length - 1 ? version.lastClock : stop.clock,
    }));
