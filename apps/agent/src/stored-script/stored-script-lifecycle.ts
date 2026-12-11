import { DateTime, Effect, Option } from "effect";

import { ToolFailed } from "../model-gateway/agent-tool.ts";
import type { TrustLevel } from "../notes/note.ts";
import { nextOccurrence } from "../time/next-occurrence.ts";
import type { StoredScriptToolServices } from "./stored-script-drafts.ts";
import type { ScheduledStoredScript, StoredScript } from "./stored-scripts.ts";

export const noTimeZoneForStoredScriptMessage =
  "The Owner's time zone is not known, so a Stored Script cannot run at a local time. Ask the Owner for their time zone first. Nothing is set up.";

const namedZoneOf = Effect.fnUntraced(function* namedZoneOf({
  namedTimeZone,
}: StoredScriptToolServices) {
  const zone = yield* namedTimeZone;
  return Option.isNone(zone)
    ? yield* new ToolFailed({ message: noTimeZoneForStoredScriptMessage })
    : zone.value;
});

export const requireOwnerTimeZone = (services: StoredScriptToolServices) =>
  namedZoneOf(services).pipe(Effect.asVoid);

const sameRhythm = (
  first: ScheduledStoredScript,
  second: ScheduledStoredScript
) => JSON.stringify(first.start.rhythm) === JSON.stringify(second.start.rhythm);

interface StartedVersion {
  readonly current: ScheduledStoredScript;
  readonly next: ScheduledStoredScript;
  readonly trustLevel: TrustLevel;
  readonly eventId: string;
}

const startFirstVersion = Effect.fnUntraced(function* startFirstVersion(
  services: StoredScriptToolServices,
  { next, trustLevel, eventId }: StartedVersion
) {
  const zone = yield* namedZoneOf(services);
  const { schedule } = yield* services.schedules.set({
    action: { _tag: "RunStoredScript", storedScriptId: next.storedScriptId },
    setBy: "owner",
    dueAt: nextOccurrence(next.start.rhythm, yield* DateTime.now, zone),
    repeat: { rule: next.start.rhythm, timeZone: zone },
    sourceEventId: eventId,
  });
  return yield* services.storedScripts.activate(next.storedScriptId, {
    trustLevel,
    scheduleId: schedule.scheduleId,
  });
});

const applyChange = Effect.fnUntraced(function* applyChange(
  services: StoredScriptToolServices,
  { current, next, trustLevel, eventId }: StartedVersion
) {
  const applied = yield* services.storedScripts.applyVersion(current, {
    version: next.version,
    trustLevel,
  });
  if (!applied || sameRhythm(current, next) || current.scheduleId === null) {
    return applied;
  }
  const zone = yield* namedZoneOf(services);
  yield* services.schedules.change({
    scheduleId: current.scheduleId,
    dueAt: nextOccurrence(next.start.rhythm, yield* DateTime.now, zone),
    repeat: { rule: next.start.rhythm, timeZone: zone },
    eventId,
  });
  return true;
});

export const startVersion = (
  services: StoredScriptToolServices,
  started: StartedVersion
) =>
  started.current.state === "proposed"
    ? startFirstVersion(services, started)
    : applyChange(services, started);

export const stopStoredScript = Effect.fnUntraced(function* stopStoredScript(
  services: StoredScriptToolServices,
  script: StoredScript,
  eventId: string
) {
  const stopped = yield* services.storedScripts.stop(script.storedScriptId);
  if (stopped && script.scheduleId !== null) {
    yield* services.schedules.cancel({
      scheduleId: script.scheduleId,
      eventId,
    });
  }
  return stopped;
});
