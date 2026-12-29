import { Effect, Option } from "effect";

import type { NoteToolServices } from "../notes/note-tool-services.ts";
import { mcpToolServicesOf } from "../personal-agent/mcp-tool-services-of.ts";
import type { OwnerMessageToolServices } from "../personal-agent/owner-message-tool-services.ts";
import { scheduleToolServicesOf } from "../personal-agent/schedule-tool-services-of.ts";
import type { RoutineToolServices } from "../routine/routine-tool-services.ts";
import type { ToolRun } from "./tool-declaration.ts";

export const scheduleServicesOf = ({ facts, services }: ToolRun) =>
  scheduleToolServicesOf(
    services,
    facts.startedBy === "owner" || facts.steps === "Background Job"
      ? "owner-message"
      : "proactive"
  );

export const ownerTimeZoneOf = (services: OwnerMessageToolServices) =>
  scheduleToolServicesOf(services, "owner-message").ownerTimeZone;

export const recordingOf = ({
  services: { progress, redactor },
}: Pick<ToolRun, "services">) => ({ progress, redactor });

export const noteServicesOf = ({ services }: ToolRun): NoteToolServices => ({
  ...recordingOf({ services }),
  notes: services.notes,
  undos: services.undos,
  ownerTimeZone: ownerTimeZoneOf(services),
});

export const fileServicesOf = ({ services }: ToolRun) => ({
  ...recordingOf({ services }),
  files: services.files,
  ownerTimeZone: ownerTimeZoneOf(services),
});

export const routineServicesOf = ({
  services,
}: ToolRun): RoutineToolServices => ({
  ...recordingOf({ services }),
  routines: services.routines,
  coaching: {
    preferences: services.preferences,
    signals: services.coachingSignals,
  },
  undos: services.undos,
  ownerTimeZone: ownerTimeZoneOf(services),
});

export const reachedCostLimitOf = ({
  services: { scriptRuns, behavior },
}: ToolRun) =>
  Effect.map(scriptRuns.reachedCostLimitOf(behavior), Option.isSome);

export const mcpServicesOf = ({ services }: ToolRun) =>
  mcpToolServicesOf(services);
