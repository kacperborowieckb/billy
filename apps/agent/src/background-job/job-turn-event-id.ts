export const jobTurnEventIdPrefixOf = (jobId: string) => `${jobId}:`;

export const jobTurnEventIdOf = (jobId: string, stepNumber: number) =>
  `${jobTurnEventIdPrefixOf(jobId)}${stepNumber}`;
