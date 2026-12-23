export const runnerIdOf = (jobId: string, runnerNumber: number) =>
  runnerNumber === 0 ? jobId : `${jobId}-${runnerNumber}`;

export const everyRunnerIdOf = (jobId: string, lastRunnerNumber: number) =>
  Array.from({ length: lastRunnerNumber + 1 }, (_, runnerNumber) =>
    runnerIdOf(jobId, runnerNumber)
  );
