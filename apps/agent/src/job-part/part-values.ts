export const startPartToolName = "start_part";

export const finishPartToolName = "finish_part";

export const partStatuses = ["running", "done", "failed"] as const;

export type PartStatus = (typeof partStatuses)[number];
