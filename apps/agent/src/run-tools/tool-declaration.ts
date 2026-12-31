import { Option } from "effect";
import type { Effect } from "effect";

import type { PendingApprovals } from "../approval/pending-approvals.ts";
import type {
  JobTurnScope,
  JobTurnServices,
} from "../background-job/job-turn-scope.ts";
import type { PageResearch } from "../billy-page/page-research.ts";
import type { SendFileToOwner } from "../file/send-original-tool.ts";
import type { GoalJobFinish } from "../goal-work/finish-goal-job-tool.ts";
import type {
  AgentTool,
  AgentTools,
  JoinedOperations,
} from "../model-gateway/agent-tool.ts";
import type { PartBriefFacts } from "../part-brief/part-brief-check.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import type { Burst } from "../personal-agent/burst.ts";
import type { OwnerMessageToolServices } from "../personal-agent/owner-message-tool-services.ts";
import type { WorkLogRun } from "../work-log/work-log-entries.ts";
import type { RunFacts } from "./run-facts.ts";
import type { ToolFacts } from "./tool-facts.ts";

export interface CardServices {
  readonly database: AgentStorage["Service"]["database"];
  readonly draftCard: PendingApprovals["Service"]["draft"];
  readonly draftProposal: PendingApprovals["Service"]["draftProposal"];
}

export interface JobWork {
  readonly services: JobTurnServices;
  readonly scope: JobTurnScope;
}

export interface JobStep {
  readonly jobId: string;
  readonly stepNumber: number;
  readonly briefFacts?: Effect.Effect<PartBriefFacts>;
}

export interface ToolRun {
  readonly facts: RunFacts;
  readonly eventId: string;
  readonly services: OwnerMessageToolServices;
  readonly burst: Option.Option<Burst>;
  readonly answeredBurst: Option.Option<Burst>;
  readonly jobId?: string;
  readonly jobStep?: JobStep;
  readonly cards?: CardServices;
  readonly jobWork?: JobWork;
  readonly pageResearch?: PageResearch;
  readonly goalFinish?: GoalJobFinish | undefined;
  readonly workLogRun?: WorkLogRun | undefined;
  readonly sendFileToOwner?: SendFileToOwner;
}

export interface ToolsBesideThis {
  readonly offerable: () => AgentTools;
  readonly names: () => ReadonlySet<string>;
}

export interface DeclaredWork {
  readonly facts: ToolFacts;
  readonly offerable?: true;
  readonly leftOutWhen?: string;
  readonly make: (
    run: ToolRun,
    beside: ToolsBesideThis
  ) => AgentTool | undefined;
}

export interface ToolDeclaration extends DeclaredWork {
  readonly name: string;
}

export interface OperationDeclaration<
  Op extends string = string,
> extends DeclaredWork {
  readonly op: Op;
  readonly hint: string;
}

export interface JoinedToolDeclaration<Op extends string = string> extends Pick<
  JoinedOperations,
  "name" | "about" | "ability"
> {
  readonly operations: readonly OperationDeclaration<Op>[];
}

export type DeclaredTool = ToolDeclaration | JoinedToolDeclaration;

export const isJoined = (
  declared: DeclaredTool
): declared is JoinedToolDeclaration => "operations" in declared;

export const waysOf = (
  declared: DeclaredTool
): readonly (ToolDeclaration | OperationDeclaration)[] =>
  isJoined(declared) ? declared.operations : [declared];

const partOf = <Part>(part: Part | undefined, name: string): Part => {
  if (part === undefined) {
    throw new Error(`The run declares ${name} and does not give them`);
  }
  return part;
};

export const jobWorkOf = ({ jobWork }: ToolRun) =>
  partOf(jobWork, "the steps of a Background Job");

export const jobStepOf = ({ jobStep }: ToolRun) =>
  partOf(jobStep, "a step of a Background Job");

export const goalFinishOf = ({ goalFinish }: ToolRun) =>
  partOf(goalFinish, "the work for a goal");

export const pageResearchOf = ({ pageResearch }: ToolRun) =>
  partOf(pageResearch, "a page from the work of a job");

export const justWrittenBurstOf = ({ burst }: ToolRun) =>
  Option.getOrThrowWith(
    burst,
    () => new Error("The run declares a message of the Owner and has none")
  );

export const workLogRunOf = ({ workLogRun }: ToolRun) =>
  partOf(workLogRun, "a Work Log");

export const sendFileToOwnerOf = ({ sendFileToOwner }: ToolRun) =>
  partOf(sendFileToOwner, "a message of the Owner to answer with a File");

export const cardServicesOf = ({ cards }: ToolRun) =>
  partOf(cards, "a tap on a card");
