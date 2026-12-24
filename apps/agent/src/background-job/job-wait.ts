export type WaitEnd = "date" | "fire" | "latest_date" | "steering";

export interface EndedWait {
  readonly by: WaitEnd;
  readonly at: string;
}

export interface JobWait {
  readonly afterStep: number;
  readonly until: string;
  readonly triggerId?: string;
  readonly firesSince: string;
  readonly ended?: EndedWait;
}

export interface FinishedWait extends JobWait {
  readonly ended: EndedWait;
}

export const isOpenWait = (wait: JobWait | null): wait is JobWait =>
  wait !== null && wait.ended === undefined;

export const isResting = ({
  wait,
  budgetWaitUntil,
}: {
  readonly wait: JobWait | null;
  readonly budgetWaitUntil: string | null;
}) => isOpenWait(wait) || budgetWaitUntil !== null;

const isFinishedWait = (wait: JobWait | null): wait is FinishedWait =>
  wait?.ended !== undefined;

export const waitThatEndedBefore = (
  wait: JobWait | null,
  stepNumber: number
): FinishedWait | undefined =>
  isFinishedWait(wait) && wait.afterStep === stepNumber - 1 ? wait : undefined;
