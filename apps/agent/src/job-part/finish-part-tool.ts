import { Schema } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { effectInputSchema } from "../model-gateway/agent-tool.ts";
import { outcomeTool } from "../model-gateway/outcome-tool.ts";

export const FinishPartInputOf = (maxResultCharacters: number) =>
  Schema.Struct({
    result: Schema.String.pipe(
      Schema.check(
        Schema.isPattern(/\S/u),
        Schema.isMaxLength(maxResultCharacters)
      ),
      Schema.annotate({
        description: `What you found, with the exact names, dates, times, and prices, and the page of each fact. When you found nothing, say so, and say where you looked. At most ${maxResultCharacters} characters.`,
      })
    ),
    links: Schema.optionalKey(
      Schema.Array(Schema.String).pipe(
        Schema.annotate({
          description:
            "The URLs of the pages that show the result, exactly as a tool result gave them.",
        })
      )
    ),
  });

export const finishPartTool = ({
  jobNotepadMaxCharacters,
}: Pick<BehaviorConfig, "jobNotepadMaxCharacters">) =>
  outcomeTool({
    description:
      "End the search with its result. The result goes back to the job that started the search.",
    inputSchema: effectInputSchema(FinishPartInputOf(jobNotepadMaxCharacters)),
  });
