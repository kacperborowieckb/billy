import { forgetExecuteTool } from "../forget/forget-execute-tool.ts";
import { forgetExecuteToolName } from "../forget/forget-plans.ts";
import { offerFormToolName } from "../form-send/form-tool-names.ts";
import { startPartToolName } from "../job-part/part-values.ts";
import { storedScriptToolServicesOf } from "../personal-agent/stored-script-tool-services-of.ts";
import { triggerToolServicesOf } from "../personal-agent/trigger-tool-services-of.ts";
import { answerCheckInTool } from "../routine/answer-check-in-tool.ts";
import {
  answerCheckInToolName,
  snoozeCheckInToolName,
} from "../routine/routine-tool-names.ts";
import { snoozeCheckInTool } from "../routine/snooze-check-in-tool.ts";
import {
  lookForStoredScriptTool,
  startStoredScriptTool,
} from "../stored-script/stored-script-card-tools.ts";
import {
  lookForStoredScriptToolName,
  startStoredScriptToolName,
} from "../stored-script/stored-script-values.ts";
import {
  lookForWatchToolName,
  startWatchToolName,
} from "../trigger/trigger-values.ts";
import {
  lookForWatchTool,
  startWatchTool,
} from "../trigger/watch-card-tools.ts";
import { offerFormOf, startPartOf } from "./job-tools.ts";
import { ownerTimeZoneOf } from "./run-services.ts";
import { cardServicesOf } from "./tool-declaration.ts";
import type { ToolDeclaration, ToolRun } from "./tool-declaration.ts";

const watchCardServicesOf = (run: ToolRun) => ({
  ...triggerToolServicesOf(run.services),
  ...cardServicesOf(run),
});

const storedScriptCardServicesOf = (run: ToolRun) => ({
  ...storedScriptToolServicesOf(run.services),
  ...cardServicesOf(run),
});

export const cardTools: readonly ToolDeclaration[] = [
  {
    name: startPartToolName,
    facts: {
      reads: ["web pages"],
      changes: [],
      needsOwner: "tapped a card of a job",
    },
    make: startPartOf,
  },
  {
    name: offerFormToolName,
    facts: {
      reads: ["web pages"],
      changes: [],
      needsOwner: "tapped a card of a job",
    },
    make: (run) => offerFormOf(run, cardServicesOf(run)),
  },
  {
    name: lookForWatchToolName,
    facts: {
      reads: ["connected services", "web pages"],
      changes: ["new watches", "kept watches"],
      needsOwner: "tapped a card",
    },
    make: (run) => lookForWatchTool(watchCardServicesOf(run), run.eventId),
  },
  {
    name: startWatchToolName,
    facts: {
      reads: ["watches"],
      changes: ["new watches", "kept watches"],
      needsOwner: "tapped a card",
    },
    make: (run) => startWatchTool(watchCardServicesOf(run), run.eventId),
  },
  {
    name: lookForStoredScriptToolName,
    facts: {
      reads: ["connected services"],
      changes: ["Stored Scripts"],
      needsOwner: "tapped a card",
    },
    make: (run) =>
      lookForStoredScriptTool(storedScriptCardServicesOf(run), run.eventId),
  },
  {
    name: startStoredScriptToolName,
    facts: {
      reads: ["Stored Scripts"],
      changes: ["Stored Scripts"],
      needsOwner: "tapped a card",
    },
    make: (run) =>
      startStoredScriptTool(storedScriptCardServicesOf(run), run.eventId),
  },
  {
    name: forgetExecuteToolName,
    facts: {
      reads: [],
      changes: ["stored records for good"],
      needsOwner: "tapped a card",
    },
    make: ({ services, eventId }) =>
      forgetExecuteTool({ ...services, eventId }),
  },
  {
    name: answerCheckInToolName,
    facts: {
      reads: ["Routines"],
      changes: ["Routines"],
      needsOwner: "tapped a card",
    },
    make: ({ services, eventId }) =>
      answerCheckInTool({ ...services, eventId }),
  },
  {
    name: snoozeCheckInToolName,
    facts: {
      reads: ["Routines"],
      changes: ["new Schedules"],
      needsOwner: "tapped a card",
    },
    make: ({ services, eventId }) =>
      snoozeCheckInTool({
        ...services,
        ownerTimeZone: ownerTimeZoneOf(services),
        eventId,
      }),
  },
];
