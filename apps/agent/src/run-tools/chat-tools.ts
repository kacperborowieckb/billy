import { Option } from "effect";

import { askForGrantToolName } from "../approval/ask-for-grant-tool-name.ts";
import { askForGrantTool } from "../approval/ask-for-grant-tool.ts";
import { listGrantsToolName } from "../approval/list-grants-tool-name.ts";
import { listGrantsTool } from "../approval/list-grants-tool.ts";
import { makeProposalTool } from "../approval/make-proposal-tool.ts";
import {
  makeProposalToolName,
  withdrawProposalToolName,
} from "../approval/proposal-tool-names.ts";
import { withdrawProposalTool } from "../approval/withdraw-proposal-tool.ts";
import { ownWordsOf } from "../background-job/job-start.ts";
import { wakeAskingJobs } from "../background-job/wake-asking-jobs.ts";
import { contactDetailsToolName } from "../contact-details/contact-details-tool-name.ts";
import { contactDetailsTool } from "../contact-details/contact-details-tool.ts";
import {
  forgetPreviewTool,
  forgetPreviewToolName,
} from "../forget/forget-preview-tool.ts";
import { goalPlanToolName } from "../goal-plan/goal-plan-tool-name.ts";
import { goalPlanTool } from "../goal-plan/goal-plan-tool.ts";
import {
  endOnboardingTool,
  endOnboardingToolName,
} from "../onboarding/end-onboarding-tool.ts";
import { offerVoicesToolName } from "../onboarding/offer-voices-tool-name.ts";
import { offerVoicesTool } from "../onboarding/offer-voices-tool.ts";
import {
  ownerWordsOfTurn,
  trustLevelOfBurst,
} from "../personal-agent/burst.ts";
import type { Burst } from "../personal-agent/burst.ts";
import { listChangesToolOf } from "../personal-agent/list-changes-tool-of.ts";
import { reactTool, reactToolName } from "../personal-agent/react-tool.ts";
import {
  staySilentTool,
  staySilentToolName,
} from "../personal-agent/stay-silent-tool.ts";
import { storedScriptToolServicesOf } from "../personal-agent/stored-script-tool-services-of.ts";
import { triggerToolServicesOf } from "../personal-agent/trigger-tool-services-of.ts";
import { plannedJobsToolName } from "../planned-job/planned-job-values.ts";
import { plannedJobsTool } from "../planned-job/planned-jobs-tool.ts";
import { profileLimitsOf } from "../profile/profile-limits.ts";
import {
  updateProfileTool,
  updateProfileToolName,
} from "../profile/update-profile-tool.ts";
import { listChangesToolName } from "../receipt/list-changes-tool-name.ts";
import { undoReceiptItemToolName } from "../receipt/undo-output.ts";
import { undoReceiptItemTool } from "../receipt/undo-receipt-item-tool.ts";
import { settingsToolName } from "../settings/settings-names.ts";
import { settingsTool } from "../settings/settings-tool.ts";
import { storedScriptToolName } from "../stored-script/stored-script-values.ts";
import { storedScriptsTool } from "../stored-script/stored-scripts-tool.ts";
import { learnStyleToolName } from "../style-writer/learn-style-tool-name.ts";
import { learnStyleTool } from "../style-writer/learn-style-tool.ts";
import { triggerToolName } from "../trigger/trigger-values.ts";
import { offerWatchTool, triggersTool } from "../trigger/triggers-tool.ts";
import { mcpServicesOf, ownerTimeZoneOf } from "./run-services.ts";
import { jobWorkOf } from "./tool-declaration.ts";
import type { ToolDeclaration, ToolRun } from "./tool-declaration.ts";

const eventIdsOf = ([first, ...rest]: Burst): readonly [
  string,
  ...string[],
] => [first.eventId, ...rest.map(({ eventId }) => eventId)];

const profileToolServicesOf = ({
  services: { profile, undos, progress, redactor, behavior },
}: ToolRun) => ({
  profile,
  undos,
  progress,
  redactor,
  limits: profileLimitsOf(behavior),
});

export const ownerTools: readonly ToolDeclaration[] = [
  {
    name: endOnboardingToolName,
    facts: {
      reads: [],
      changes: ["chat signals"],
      needsOwner: "wrote a message",
    },
    leftOutWhen: "the onboarding is not open",
    make: ({ services, eventId }) => endOnboardingTool(services, eventId),
  },
  {
    name: updateProfileToolName,
    facts: {
      reads: [],
      changes: ["profile and style"],
      needsOwner: "in the chat",
    },
    offerable: true,
    make: (run) => updateProfileTool(profileToolServicesOf(run), run.eventId),
  },
  {
    name: contactDetailsToolName,
    facts: {
      reads: [],
      changes: ["profile and style"],
      needsOwner: "in the chat",
    },
    make: ({ services, burst, eventId }) =>
      contactDetailsTool({
        ...services,
        eventId,
        ownerWords: ownerWordsOfTurn(burst),
        afterDetailKept: wakeAskingJobs(services.backgroundJobs),
      }),
  },
  {
    name: settingsToolName,
    facts: {
      reads: ["settings"],
      changes: ["settings"],
      needsOwner: "in the chat",
    },
    offerable: true,
    make: ({ services, burst, eventId }) =>
      settingsTool({
        ...services,
        eventId,
        ownerTimeZone: ownerTimeZoneOf(services),
        defaultQuietHours: services.behavior.quietHours,
        defaultSends: services.behavior.proactiveMessageBudget,
        ownerMessageEventIds: Option.match(burst, {
          onNone: () => [],
          onSome: eventIdsOf,
        }),
      }),
  },
];

export const undoTools: readonly ToolDeclaration[] = [
  {
    name: undoReceiptItemToolName,
    facts: {
      reads: ["changes and Grants"],
      changes: ["earlier changes"],
      needsOwner: "in the chat",
    },
    make: (run) => {
      const { services, eventId } = run;
      const { behavior } = services;
      return undoReceiptItemTool(
        {
          ...services,
          profileLimits: profileLimitsOf(behavior),
          ownerTimeZone: ownerTimeZoneOf(services),
          defaultQuietHours: behavior.quietHours,
          maxActiveScheduledTasks: behavior.maxActiveScheduledTasks,
          maxActiveAgentSchedules: behavior.maxActiveAgentSchedules,
          mcp: mcpServicesOf(run),
        },
        eventId
      );
    },
  },
];

export const proposalTools: readonly ToolDeclaration[] = [
  {
    name: withdrawProposalToolName,
    facts: {
      reads: [],
      changes: ["Proposals"],
      needsOwner: "in the chat",
    },
    offerable: true,
    make: ({ services, eventId }) => withdrawProposalTool(services, eventId),
  },
];

export const conversationTools: readonly ToolDeclaration[] = [
  {
    name: learnStyleToolName,
    facts: {
      reads: [],
      changes: ["profile and style"],
      needsOwner: "in the chat",
    },
    make: ({ services, eventId, answeredBurst }, beside) =>
      learnStyleTool(
        {
          learning: services.styleLearning,
          progress: services.progress,
          redactor: services.redactor,
        },
        {
          eventId,
          burstEventIds: Option.map(answeredBurst, eventIdsOf),
          behavior: services.behavior,
          localToolNames: beside.names,
        }
      ),
  },
  {
    name: makeProposalToolName,
    facts: { reads: [], changes: ["Proposals"] },
    make: (_run, beside) => makeProposalTool(beside.offerable()),
  },
  {
    name: offerVoicesToolName,
    facts: {
      reads: [],
      changes: ["Proposals"],
      needsOwner: "in the chat",
    },
    make: () => offerVoicesTool,
  },
  {
    name: staySilentToolName,
    facts: {
      reads: [],
      changes: ["chat signals"],
      needsOwner: "in the chat",
    },
    make: () => staySilentTool,
  },
  {
    name: reactToolName,
    facts: {
      reads: [],
      changes: ["chat signals"],
      needsOwner: "in the chat",
    },
    make: () => reactTool,
  },
  {
    name: forgetPreviewToolName,
    facts: {
      reads: ["Notes", "files", "goals", "Routines", "watches"],
      changes: ["stored records for good"],
      needsOwner: "in the chat",
    },
    make: ({ services, eventId, answeredBurst }) =>
      forgetPreviewTool({
        ...services,
        eventId,
        inOwnerMessageTurn: Option.exists(
          answeredBurst,
          (burst) => trustLevelOfBurst(burst) === "owner"
        ),
      }),
  },
];

export const watchTools: readonly ToolDeclaration[] = [
  {
    name: triggerToolName,
    facts: {
      reads: ["watches"],
      changes: ["new watches", "kept watches"],
      needsOwner: "in the chat",
    },
    make: ({ services, burst, eventId }) =>
      triggersTool(triggerToolServicesOf(services), {
        ownerWords: Option.flatMap(burst, ownWordsOf),
        eventId,
      }),
  },
  {
    name: triggerToolName,
    facts: { reads: ["watches"], changes: ["new watches"] },
    make: (run) =>
      offerWatchTool(triggerToolServicesOf(run.services), {
        ownerWords: Option.some(jobWorkOf(run).scope.ownerWords),
        eventId: run.eventId,
      }),
  },
  {
    name: storedScriptToolName,
    facts: {
      reads: ["Stored Scripts"],
      changes: ["Stored Scripts"],
      needsOwner: "in the chat",
    },
    make: ({ services, burst, eventId }) =>
      storedScriptsTool(storedScriptToolServicesOf(services), burst, eventId),
  },
  {
    name: goalPlanToolName,
    facts: {
      reads: ["goals"],
      changes: ["goals"],
      needsOwner: "in the chat",
    },
    make: ({ services, burst, eventId }) =>
      goalPlanTool(
        { ...services, ownerTimeZone: ownerTimeZoneOf(services) },
        burst,
        eventId
      ),
  },
  {
    name: plannedJobsToolName,
    facts: {
      reads: ["goals"],
      changes: ["goals"],
      needsOwner: "in the chat",
    },
    make: ({ services, burst, eventId }) =>
      plannedJobsTool(
        { ...services, ownerTimeZone: ownerTimeZoneOf(services) },
        burst,
        eventId
      ),
  },
];

export const historyTools: readonly ToolDeclaration[] = [
  {
    name: listChangesToolName,
    facts: {
      reads: ["changes and Grants"],
      changes: [],
      needsOwner: "in the chat",
    },
    make: ({ services, eventId }) => listChangesToolOf(eventId, services),
  },
  {
    name: listGrantsToolName,
    facts: {
      reads: ["changes and Grants"],
      changes: [],
      needsOwner: "in the chat",
    },
    make: ({ services, eventId }) =>
      listGrantsTool({ ...services, catalog: services.mcp.catalog, eventId }),
  },
  {
    name: askForGrantToolName,
    facts: {
      reads: ["connected services"],
      changes: ["Grants"],
      needsOwner: "in the chat",
    },
    make: (run) =>
      askForGrantTool({
        grants: run.services.grants,
        mcp: mcpServicesOf(run),
        burst: run.burst,
        eventId: run.eventId,
        progress: run.services.progress,
        redactor: run.services.redactor,
      }),
  },
];
