import type {
  ChangeArea,
  OwnerPresence,
  ReadArea,
  RunFacts,
  StepLoop,
} from "./run-facts.ts";

export interface ToolFacts {
  readonly reads: readonly ReadArea[];
  readonly changes: readonly ChangeArea[];
  readonly needsOwner?: OwnerPresence;
  readonly takesMinutes?: true;
  readonly startsWork?: true;
  readonly needsWorkLog?: true;
  readonly needsGoal?: true;
  readonly needsPictures?: true;
  readonly needsForms?: true;
  readonly needsLeftOutResults?: true;
  readonly steps?: StepLoop;
}

const reasonOfOwner: Readonly<Record<OwnerPresence, string>> = {
  "in the chat": "it needs the Owner in the chat",
  "wrote a message": "it needs a message that the Owner just wrote",
  "tapped a card": "it runs only from a tap of the Owner",
  "tapped a card of a job":
    "it runs only from a tap of the Owner on a card of a job",
};

const outsideOf = <Area extends string>(
  areas: readonly Area[],
  allowed: readonly Area[]
) => areas.filter((area) => !allowed.includes(area));

const missingNeedOf = (tool: ToolFacts, run: RunFacts): string | undefined => {
  if (tool.needsWorkLog === true && run.hasWorkLog !== true) {
    return "it belongs to repeated work with a Work Log";
  }
  if (tool.needsGoal === true && run.forGoal !== true) {
    return "it belongs to the work for a goal";
  }
  if (tool.needsPictures === true && run.sendsPictures !== true) {
    return "the run sends no pictures";
  }
  if (tool.needsForms === true && run.preparesForms !== true) {
    return "the run prepares no forms";
  }
  if (tool.needsLeftOutResults === true && run.leavesOutResults !== true) {
    return "the input of the run leaves out no approved result";
  }
  return undefined;
};

export const missingReasonOf = (
  tool: ToolFacts,
  run: RunFacts
): string | undefined => {
  if (tool.steps !== undefined && tool.steps !== run.steps) {
    return `it belongs to the steps of a ${tool.steps}`;
  }
  if (tool.needsOwner !== undefined && !run.owner.includes(tool.needsOwner)) {
    return reasonOfOwner[tool.needsOwner];
  }
  if (tool.takesMinutes === true && !run.hasMinutes) {
    return "it can take minutes";
  }
  if (tool.startsWork === true && !run.startsWork) {
    return "it starts work";
  }
  const missingNeed = missingNeedOf(tool, run);
  if (missingNeed !== undefined) {
    return missingNeed;
  }
  const unread = outsideOf(tool.reads, run.reads);
  if (unread.length > 0) {
    return `the run does not read ${unread.join(", ")}`;
  }
  const unchanged = outsideOf(tool.changes, run.changes);
  return unchanged.length > 0
    ? `the run does not change ${unchanged.join(", ")}`
    : undefined;
};
