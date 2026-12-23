import { Schema } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { effectInputSchema } from "../model-gateway/agent-tool.ts";
import { outcomeTool } from "../model-gateway/outcome-tool.ts";

export const keepWorkingToolName = "keep_working";

export const finishJobToolName = "finish_job";

export const KeepWorkingInputOf = (maxNotepadCharacters: number) =>
  Schema.Struct({
    notepad: Schema.String.pipe(
      Schema.check(Schema.isMaxLength(maxNotepadCharacters)),
      Schema.annotate({
        description: `Everything that the next step must know: what you found, with the ids of Notes and Files, and what is still to do. The next step sees only the goal and this notepad. At most ${maxNotepadCharacters} characters.`,
      })
    ),
  });

export const FinishJobInput = Schema.Struct({
  result: Schema.String.pipe(
    Schema.check(Schema.isMinLength(1)),
    Schema.annotate({
      description:
        "The result as the message that the Owner gets. Write it for the Owner, in the language of the words of the Owner in the goal, also when the pages that you read use a different language.",
    })
  ),
});

export const keepWorkingTool = ({
  jobNotepadMaxCharacters,
}: Pick<BehaviorConfig, "jobNotepadMaxCharacters">) =>
  outcomeTool({
    description: `End this step when the job needs more steps. Rewrite the notepad in full: the next step starts from the goal, this notepad, and the outcomes of the calls that waited for the Owner. When calls of this step wait for the Owner's tap, the next step starts after the Owner answers.`,
    inputSchema: effectInputSchema(KeepWorkingInputOf(jobNotepadMaxCharacters)),
  });

export const finishJobTool = outcomeTool({
  description:
    "End the job with its result. Code sends the result to the Owner as one message, with the card of the calls of this step that wait for the Owner's tap, and keeps the result as a File.",
  inputSchema: effectInputSchema(FinishJobInput),
});
