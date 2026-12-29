import { goalPlanTool } from "../goal-plan/goal-plan-tool.ts";
import { goalsToolName } from "../goal-plan/goals-tool-names.ts";
import type {
  GoalOp,
  GoalPlanChangeOp,
  PlannedJobOp,
} from "../goal-plan/goals-tool-names.ts";
import { listGoalsTool } from "../goal-plan/list-goals-tool.ts";
import { plannedJobTool } from "../planned-job/planned-jobs-tool.ts";
import { ownerTimeZoneOf } from "./run-services.ts";
import type {
  JoinedToolDeclaration,
  OperationDeclaration,
  ToolRun,
} from "./tool-declaration.ts";
import type { ToolFacts } from "./tool-facts.ts";

const goalServicesOf = ({ services }: ToolRun) => ({
  ...services,
  ownerTimeZone: ownerTimeZoneOf(services),
});

const factsOfChange: ToolFacts = {
  reads: ["goals"],
  changes: ["goals"],
  needsOwner: "in the chat",
};

const planChange = (
  op: GoalPlanChangeOp,
  hint: string
): OperationDeclaration<GoalOp> => ({
  op,
  hint,
  facts: factsOfChange,
  make: (run) => goalPlanTool(goalServicesOf(run), run, op),
});

const jobChange = (
  op: PlannedJobOp,
  hint: string
): OperationDeclaration<GoalOp> => ({
  op,
  hint,
  facts: factsOfChange,
  make: (run) => plannedJobTool(goalServicesOf(run), run, op),
});

export const goalsTool: JoinedToolDeclaration<GoalOp> = {
  name: goalsToolName,
  about:
    "The goals of the Owner: one Goal Plan for each goal, and its Planned Job, the one next job that you do alone for it. A plan and a task give you no permission. Take goalPlanId from op list.",
  ability: { group: "Goals" },
  operations: [
    {
      op: "list",
      hint: "List the Goal Plans with their Planned Jobs.",
      facts: { reads: ["goals"], changes: [], needsOwner: "in the chat" },
      make: (run) => listGoalsTool(goalServicesOf(run), run.eventId),
    },
    planChange(
      "start",
      "Start a Goal Plan when the Owner names something to reach or keep up over weeks or months."
    ),
    planChange("change", "Change a plan."),
    planChange("pause", "Pause it."),
    planChange("continue", "Continue it."),
    planChange("end", "End it."),
    jobChange("plan_job", "Plan your next job for a goal."),
    jobChange("change_job", "Change that job."),
    jobChange("stop_job", "Stop that job."),
  ],
};
