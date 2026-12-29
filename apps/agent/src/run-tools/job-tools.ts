import { Effect, Option } from "effect";

import { handOverToJobTool } from "../background-job/hand-over-tool.ts";
import { refusalOfFinished } from "../background-job/job-message-items.ts";
import {
  finishJobTool,
  finishJobToolName,
  keepWorkingTool,
  keepWorkingToolName,
} from "../background-job/job-turn-tools.ts";
import { listBackgroundJobsToolName } from "../background-job/list-background-jobs-tool-name.ts";
import { listBackgroundJobsTool } from "../background-job/list-background-jobs-tool.ts";
import { messageBackgroundJobToolName } from "../background-job/message-background-job-tool-name.ts";
import { messageBackgroundJobTool } from "../background-job/message-background-job-tool.ts";
import { refusalWithoutNewResult } from "../background-job/pages-of-job.ts";
import { readApprovedResultToolName } from "../background-job/read-approved-result-tool-name.ts";
import { readApprovedResultTool } from "../background-job/read-approved-result-tool.ts";
import {
  saveJobFileTool,
  saveJobFileToolName,
} from "../background-job/save-job-file-tool.ts";
import { sendPicturesToolName } from "../background-job/send-pictures-tool-name.ts";
import { sendPicturesTool } from "../background-job/send-pictures-tool.ts";
import { showCurrentScreenToolName } from "../background-job/show-current-screen-tool-name.ts";
import { showCurrentScreenTool } from "../background-job/show-current-screen-tool.ts";
import { startBackgroundJobToolName } from "../background-job/start-background-job-tool-name.ts";
import { startBackgroundJobTool } from "../background-job/start-background-job-tool.ts";
import { stopBackgroundJobToolName } from "../background-job/stop-background-job-tool-name.ts";
import { stopBackgroundJobTool } from "../background-job/stop-background-job-tool.ts";
import { refusalOfFirstTextBesideForms } from "../background-job/text-beside-settled-form.ts";
import {
  waitUntilTool,
  waitUntilToolName,
} from "../background-job/wait-until-tool.ts";
import { refusalWhileFormWaits } from "../background-job/waits-for-form.ts";
import { refusalOfFirstFinishBeforeNewForm } from "../background-job/words-without-form.ts";
import { runBrowserTaskToolName } from "../browser-task/browser-task-names.ts";
import { browserTaskTool } from "../browser-task/browser-task-tool.ts";
import {
  readFilePagesTool,
  readFilePagesToolName,
} from "../file/read-file-pages-tool.ts";
import { completeFormDetailsTool } from "../form-send/complete-form-details-tool.ts";
import {
  completeFormDetailsToolName,
  offerFormToolName,
} from "../form-send/form-tool-names.ts";
import { offerFormTool } from "../form-send/offer-form-tool.ts";
import { finishGoalJobTool } from "../goal-work/finish-goal-job-tool.ts";
import { finishPartTool } from "../job-part/finish-part-tool.ts";
import {
  finishPartToolName,
  startPartToolName,
} from "../job-part/part-values.ts";
import { startPartTool } from "../job-part/start-part-tool.ts";
import { ownerTimeZoneOf } from "./run-services.ts";
import {
  goalFinishOf,
  jobStepOf,
  jobWorkOf,
  justWrittenBurstOf,
  pageResearchOf,
} from "./tool-declaration.ts";
import type {
  CardServices,
  ToolDeclaration,
  ToolRun,
} from "./tool-declaration.ts";

export const startPartOf = (run: ToolRun) =>
  startPartTool({ ...run.services, eventId: run.eventId }, jobStepOf(run));

export const offerFormOf = (run: ToolRun, cards?: CardServices) =>
  offerFormTool(
    {
      ...run.services,
      ownerTimeZone: ownerTimeZoneOf(run.services),
      eventId: run.eventId,
    },
    jobStepOf(run),
    cards
  );

const reachedCostLimitOf = ({ services: { scriptRuns, behavior } }: ToolRun) =>
  Effect.map(scriptRuns.reachedCostLimitOf(behavior), Option.isSome);

export const jobControlTools: readonly ToolDeclaration[] = [
  {
    name: startBackgroundJobToolName,
    facts: {
      reads: [],
      changes: [],
      needsOwner: "wrote a message",
      startsWork: true,
    },
    make: (run) =>
      startBackgroundJobTool(
        run.services,
        justWrittenBurstOf(run),
        run.eventId
      ),
  },
  {
    name: startBackgroundJobToolName,
    facts: { reads: [], changes: [], startsWork: true },
    make: () => handOverToJobTool,
  },
  {
    name: listBackgroundJobsToolName,
    facts: {
      reads: ["Background Jobs"],
      changes: [],
      needsOwner: "wrote a message",
    },
    make: ({ services, eventId }) =>
      listBackgroundJobsTool({
        ...services,
        ownerTimeZone: ownerTimeZoneOf(services),
        eventId,
      }),
  },
  {
    name: stopBackgroundJobToolName,
    facts: {
      reads: ["Background Jobs"],
      changes: ["Background Jobs"],
      needsOwner: "in the chat",
    },
    make: ({ services, eventId, burst }) =>
      stopBackgroundJobTool({
        ...services,
        burst,
        ownerTimeZone: ownerTimeZoneOf(services),
        eventId,
        stopJob: (jobId, stoppedBy) =>
          services.stopJob(services.behavior, jobId, stoppedBy),
      }),
  },
  {
    name: showCurrentScreenToolName,
    facts: {
      reads: ["Background Jobs"],
      changes: [],
      needsOwner: "wrote a message",
    },
    make: ({ services, eventId }) =>
      showCurrentScreenTool({
        ...services,
        ownerTimeZone: ownerTimeZoneOf(services),
        eventId,
      }),
  },
  {
    name: messageBackgroundJobToolName,
    facts: {
      reads: ["Background Jobs"],
      changes: [],
      needsOwner: "wrote a message",
      startsWork: true,
    },
    make: (run) =>
      messageBackgroundJobTool(
        run.services,
        justWrittenBurstOf(run),
        run.eventId
      ),
  },
];

export const longWorkTools: readonly ToolDeclaration[] = [
  {
    name: readFilePagesToolName,
    facts: { reads: ["files"], changes: [], takesMinutes: true },
    make: (run) => {
      const { services } = run;
      const { extractor, recordExtractUsage } = jobWorkOf(run).services;
      return readFilePagesTool(
        {
          ...services,
          extractor,
          recordExtractUsage,
          reachedCostLimit: reachedCostLimitOf(run),
        },
        run.eventId
      );
    },
  },
  {
    name: saveJobFileToolName,
    facts: { reads: [], changes: ["job files"], steps: "Background Job" },
    make: (run) => {
      const { services, eventId } = run;
      const { jobId, trustLevel } = jobWorkOf(run).scope;
      return saveJobFileTool(
        {
          files: services.files,
          jobId,
          trustLevel,
          maxCharacters: services.behavior.jobFileMaxCharacters,
          progress: services.progress,
          redactor: services.redactor,
        },
        eventId
      );
    },
  },
  {
    name: runBrowserTaskToolName,
    facts: { reads: ["web pages"], changes: [], takesMinutes: true },
    make: (run) => {
      const { services, scope } = jobWorkOf(run);
      return browserTaskTool(
        {
          ...run.services,
          ...services,
          ownerTimeZone: ownerTimeZoneOf(run.services),
          reachedCostLimit: reachedCostLimitOf(run),
        },
        {
          ...scope,
          sendsPictures: run.facts.sendsPictures === true,
          preparesForms: run.facts.preparesForms === true,
        }
      );
    },
  },
];

export const stepTools: readonly ToolDeclaration[] = [
  {
    name: readApprovedResultToolName,
    facts: {
      reads: [],
      changes: [],
      steps: "Background Job",
      needsLeftOutResults: true,
    },
    make: (run) =>
      readApprovedResultTool(
        { ...run.services, eventId: run.eventId },
        jobWorkOf(run).scope.approvedReads
      ),
  },
  {
    name: sendPicturesToolName,
    facts: {
      reads: [],
      changes: [],
      steps: "Background Job",
      needsPictures: true,
    },
    make: (run) => {
      const { services, eventId } = run;
      const { jobId, onMessageWaits } = jobWorkOf(run).scope;
      return sendPicturesTool({
        backgroundJobs: services.backgroundJobs,
        progress: services.progress,
        redactor: services.redactor,
        eventId,
        jobId,
        onMessageWaits,
      });
    },
  },
  {
    name: startPartToolName,
    facts: { reads: ["web pages"], changes: [], steps: "Background Job" },
    make: startPartOf,
  },
  {
    name: offerFormToolName,
    facts: {
      reads: ["web pages"],
      changes: [],
      steps: "Background Job",
      needsForms: true,
    },
    make: (run) => offerFormOf(run),
  },
  {
    name: completeFormDetailsToolName,
    facts: {
      reads: [],
      changes: [],
      steps: "Background Job",
      needsForms: true,
    },
    make: (run) =>
      completeFormDetailsTool(
        { ...run.services, eventId: run.eventId },
        jobWorkOf(run).scope
      ),
  },
  {
    name: finishPartToolName,
    facts: { reads: [], changes: [], steps: "Part" },
    make: ({ services }) => finishPartTool(services.behavior),
  },
  {
    name: keepWorkingToolName,
    facts: { reads: [], changes: [], steps: "Background Job" },
    make: ({ services }) => keepWorkingTool(services.behavior),
  },
  {
    name: waitUntilToolName,
    facts: { reads: [], changes: [], steps: "Background Job" },
    make: ({ services }) =>
      waitUntilTool({ ...services, ownerTimeZone: ownerTimeZoneOf(services) }),
  },
  {
    name: finishJobToolName,
    facts: {
      reads: [],
      changes: [],
      steps: "Background Job",
      needsGoal: true,
    },
    make: (run) => {
      const goalFinish = goalFinishOf(run);
      return finishGoalJobTool({
        ...goalFinish,
        refusalOf: (answer) =>
          refusalWhileFormWaits(run.services, jobWorkOf(run).scope).pipe(
            Effect.orDie,
            Effect.flatMap((refusal) =>
              refusal === undefined
                ? goalFinish.refusalOf(answer)
                : Effect.succeed(Option.some(refusal))
            )
          ),
      });
    },
  },
  {
    name: finishJobToolName,
    facts: { reads: [], changes: [], steps: "Background Job" },
    make: (run) => {
      const { scope } = jobWorkOf(run);
      const { backgroundJobs } = run.services;
      const pageRefusalOf = refusalWithoutNewResult(
        backgroundJobs,
        pageResearchOf(run)
      );
      const textRefusalOf = refusalOfFirstTextBesideForms();
      const newWordsRefusalOf = refusalOfFirstFinishBeforeNewForm(
        scope.newestWords
      );
      return finishJobTool((finished) =>
        Effect.gen(function* refusalOfFinish() {
          const made = yield* backgroundJobs.madeForOwner(scope.jobId);
          const refusal =
            (yield* refusalWhileFormWaits(run.services, scope)) ??
            refusalOfFinished(finished, made) ??
            newWordsRefusalOf(made.forms) ??
            textRefusalOf(finished, made.forms);
          return refusal === undefined
            ? yield* pageRefusalOf
            : Option.some(refusal);
        }).pipe(Effect.orDie)
      );
    },
  },
];
