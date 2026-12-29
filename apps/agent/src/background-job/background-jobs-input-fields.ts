import { Schema } from "effect";

import { backgroundJobsWith } from "./background-jobs-tool-names.ts";
import { startBackgroundJobToolName } from "./start-background-job-tool-name.ts";

export const jobIdField = Schema.String.pipe(
  Schema.annotate({
    description: `The id of the job that the Owner means, from ${startBackgroundJobToolName} or ${backgroundJobsWith("list")}. Leave it out when the Owner does not say which job: code takes the only one that runs.`,
  })
);
