export const jobTurnEventIdPrefixOf = (jobId: string) => `${jobId}:`;

export const jobTurnEventIdOf = (jobId: string, stepNumber: number) =>
  `${jobTurnEventIdPrefixOf(jobId)}${stepNumber}`;

export const jobTurnEventIdsUpTo = (jobId: string, lastStepNumber: number) =>
  Array.from({ length: lastStepNumber }, (_, index) =>
    jobTurnEventIdOf(jobId, index + 1)
  );

export const stepNumberOfTurnEventId = (eventId: string) =>
  Number(eventId.slice(eventId.lastIndexOf(":") + 1));

export const jobIdOfTurnEventId = (eventId: string) =>
  eventId.slice(0, Math.max(eventId.lastIndexOf(":"), 0));
