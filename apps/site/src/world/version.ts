import type { NavLink } from "../components/nav-links";
import { navLinks } from "../components/nav-links";
import { stops } from "./story";
import type { Sky, Stop, StopId } from "./story";

export const skies = [
  "river",
  "lake",
  "meadow",
  "pines",
  "night",
] as const satisfies readonly Sky[];

export interface Journey {
  stops: readonly StopId[];
  notes: number;
  latestSky: Sky;
  lastClock: string;
  hasScenery: boolean;
  hasComposer: boolean;
  hasWalk: boolean;
  hasPromises: boolean;
}

export interface Version {
  label: string;
  path: string;
  tone: "light" | "dark";
  links: readonly NavLink[];
  journey?: Journey;
}

const wholeDay = ["train", "money", "clinic", "trip", "wine", "dad"] as const;
const shortDay = ["train", "money", "clinic", "dad"] as const;

const linksOn = (path: string, links: readonly NavLink[] = navLinks) =>
  links.map(({ href, label }) => ({ href: href.replace("/", path), label }));

export const versions = {
  original: {
    label: "Original",
    path: "/",
    tone: "dark",
    links: navLinks,
    journey: {
      stops: wholeDay,
      notes: 6,
      latestSky: "night",
      lastClock: "21:00",
      hasScenery: true,
      hasComposer: true,
      hasWalk: true,
      hasPromises: true,
    },
  },
  dusk: {
    label: "Dusk",
    path: "/versions/dusk",
    tone: "light",
    links: linksOn("/versions/dusk"),
    journey: {
      stops: wholeDay,
      notes: 6,
      latestSky: "pines",
      lastClock: "20:45",
      hasScenery: true,
      hasComposer: true,
      hasWalk: true,
      hasPromises: true,
    },
  },
  paper: {
    label: "Paper",
    path: "/versions/paper",
    tone: "light",
    links: linksOn("/versions/paper"),
    journey: {
      stops: shortDay,
      notes: 4,
      latestSky: "meadow",
      lastClock: "18:30",
      hasScenery: false,
      hasComposer: false,
      hasWalk: false,
      hasPromises: false,
    },
  },
  window: {
    label: "Window",
    path: "/versions/window",
    tone: "light",
    links: linksOn("/versions/window", [
      { href: "/#day", label: "A week with Billy" },
      { href: "/#yes", label: "Your yes" },
      { href: "/#faq", label: "Questions" },
      { href: "/#self-host", label: "Self-host" },
    ]),
  },
  list: {
    label: "List",
    path: "/versions/list",
    tone: "light",
    links: linksOn("/versions/list", [
      { href: "/#day", label: "Your list" },
      { href: "/#yes", label: "Your yes" },
      { href: "/#faq", label: "Questions" },
      { href: "/#self-host", label: "Self-host" },
    ]),
  },
  app: {
    label: "App",
    path: "/versions/app",
    tone: "light",
    links: linksOn("/versions/app", [
      { href: "/#day", label: "A day with Billy" },
      { href: "/#faq", label: "Questions" },
      { href: "/#self-host", label: "Self-host" },
    ]),
  },
} as const satisfies Record<string, Version>;

export type VersionName = keyof typeof versions;

export const versionNames = Object.keys(versions) as VersionName[];

export const journeyNamed = (name = "original"): Journey => {
  const version: Version = versions[name as VersionName] ?? versions.original;
  return version.journey ?? versions.original.journey;
};

export const noLaterThan = (latest: Sky, sky: Sky) =>
  skies.indexOf(sky) > skies.indexOf(latest) ? latest : sky;

export const stopsOf = (journey: Journey): readonly Stop[] =>
  stops
    .filter(({ id }) => journey.stops.includes(id))
    .map((stop, index, chosen) => ({
      ...stop,
      sky: noLaterThan(journey.latestSky, stop.sky),
      clock: index === chosen.length - 1 ? journey.lastClock : stop.clock,
    }));
