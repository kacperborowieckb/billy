import { Data } from "effect";

export class SubjectHasRunningJob extends Data.TaggedError(
  "SubjectHasRunningJob"
)<{
  readonly subjectId: string;
}> {}
