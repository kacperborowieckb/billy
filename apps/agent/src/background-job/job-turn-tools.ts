import { Schema } from "effect";
import type { Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { maxCommentCharacters } from "../browser-task/comment-length.ts";
import { effectInputSchema } from "../model-gateway/agent-tool.ts";
import { outcomeTool } from "../model-gateway/outcome-tool.ts";
import { NotepadOf } from "./job-notepad.ts";

export const keepWorkingToolName = "keep_working";

export const finishJobToolName = "finish_job";

export const KeepWorkingInputOf = (maxNotepadCharacters: number) =>
  Schema.Struct({
    notepad: NotepadOf(maxNotepadCharacters),
  });

export const PlacedPictureSchema = Schema.Struct({
  picture: Schema.Int.pipe(
    Schema.annotate({ description: "The number of a picture of this job." })
  ),
  comment: Schema.optionalKey(
    Schema.String.pipe(
      Schema.check(Schema.isMaxLength(maxCommentCharacters)),
      Schema.annotate({
        description: `Your comment for the Owner, at most ${maxCommentCharacters} characters. Leave it out to keep the comment that the picture has. Code adds the link of the page.`,
      })
    )
  ),
});

export type PlacedPicture = typeof PlacedPictureSchema.Type;

export const PlacedFormSchema = Schema.Struct({
  form: Schema.Int.pipe(
    Schema.annotate({
      description:
        "The number of a form of this job. Code puts the message that it wrote about the form here.",
    })
  ),
});

const ResultItemSchema = Schema.Union([
  Schema.Struct({
    text: Schema.String.pipe(Schema.check(Schema.isPattern(/\S/u))),
  }),
  PlacedPictureSchema,
  PlacedFormSchema,
  Schema.Struct({
    album: Schema.Array(PlacedPictureSchema).pipe(
      Schema.check(Schema.isMinLength(2)),
      Schema.annotate({
        description:
          "Pictures that belong together, in one message. The Owner reads the comment of a picture in an album only after opening it, so put what matters in a text.",
      })
    ),
  }),
]);

const resultRule =
  "Write it for the Owner, in the language of the words of the Owner in the goal, also when the pages that you read use a different language.";

export const FinishJobInput = Schema.Struct({
  result: Schema.Union([
    Schema.String.pipe(Schema.check(Schema.isMinLength(1))),
    Schema.Array(ResultItemSchema).pipe(Schema.check(Schema.isMinLength(1))),
  ]).pipe(
    Schema.annotate({
      description: `The result as the Owner gets it: one text, or a list of texts, pictures, albums, and forms that code sends in your order. ${resultRule}`,
    })
  ),
  leaveOutPictures: Schema.optionalKey(
    Schema.Boolean.pipe(
      Schema.annotate({
        description:
          "true when the pictures of the job do not help the Owner. When you place no picture and leave this out, code sends each picture that the Owner did not get yet after the text.",
      })
    )
  ),
});

export type FinishedJob = typeof FinishJobInput.Type;

export const keepWorkingTool = ({
  jobNotepadMaxCharacters,
}: Pick<BehaviorConfig, "jobNotepadMaxCharacters">) =>
  outcomeTool({
    description: `End this step when the job needs more steps. Rewrite the notepad in full: the next step starts from the goal, this notepad, and the outcomes of the calls that waited for the Owner, with the results of the reads that the Owner approved. When calls of this step wait for the Owner's tap, the next step starts after the Owner answers.`,
    inputSchema: effectInputSchema(KeepWorkingInputOf(jobNotepadMaxCharacters)),
  });

export const finishJobTool = (
  refusalOf: (finished: FinishedJob) => Effect.Effect<Option.Option<string>>
) =>
  outcomeTool({
    description:
      "End the job with its result. Code sends the result to the Owner, with the card of the calls of this step that wait for the Owner's tap, and keeps the result as a File. Code sends each page that this job made with the result. When the job took pictures, choose the form that gives the Owner the most: a text alone, a picture that is the whole answer, pictures with comments between texts, or an album. A picture that you do not place is left out. When the job has a form, place it: code wrote what the Owner must know about it, so do not say it again. When you place no form, code sends each one after the result.",
    inputSchema: effectInputSchema(FinishJobInput),
    refusalOf,
  });
