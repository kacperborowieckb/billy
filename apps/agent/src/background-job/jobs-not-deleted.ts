import { Data } from "effect";

export class JobsNotDeleted extends Data.TaggedError("JobsNotDeleted")<{
  readonly openSteps: number;
}> {
  override get message() {
    return `Some Background Jobs of the Owner still have a Workflow instance (open steps: ${this.openSteps})`;
  }
}
