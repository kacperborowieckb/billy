import { partRunnerIdOf } from "../job-part/part-ids.ts";

export const runnerIdOf = (jobId: string, runnerNumber: number) =>
  runnerNumber === 0 ? jobId : `${jobId}-${runnerNumber}`;

interface JobInstances {
  readonly jobId: string;
  readonly runnerNumber: number;
  readonly lastPartNumber: number;
}

export const everyInstanceIdOf = ({
  jobId,
  runnerNumber,
  lastPartNumber,
}: JobInstances) => [
  ...Array.from({ length: runnerNumber + 1 }, (_, index) =>
    runnerIdOf(jobId, index)
  ),
  ...Array.from({ length: lastPartNumber }, (_, index) =>
    partRunnerIdOf({ jobId, partNumber: index + 1 })
  ),
];
