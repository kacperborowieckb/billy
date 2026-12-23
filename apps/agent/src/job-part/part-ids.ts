export interface PartRun {
  readonly jobId: string;
  readonly partNumber: number;
}

const runnerMark = "-part-";

export const partRunnerIdOf = ({ jobId, partNumber }: PartRun) =>
  `${jobId}${runnerMark}${partNumber}`;

export const partRunOf = (
  jobId: string,
  runnerId: string | undefined
): PartRun | undefined =>
  runnerId?.startsWith(`${jobId}${runnerMark}`) === true
    ? {
        jobId,
        partNumber: Number(runnerId.slice(jobId.length + runnerMark.length)),
      }
    : undefined;

export const partEventIdOf = ({ jobId, partNumber }: PartRun) =>
  `${jobId}:part-${partNumber}`;
