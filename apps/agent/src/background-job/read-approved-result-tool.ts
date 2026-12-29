import { Effect, Schema } from "effect";

import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { RecordedToolServices } from "../personal-agent/recorded-tool.ts";
import { partsOfRead } from "./approved-reads.ts";
import type { ApprovedRead } from "./approved-reads.ts";
import { readApprovedResultToolName } from "./read-approved-result-tool-name.ts";

export const approvedResultNotReadMessage = "The result could not be read.";

export const unknownApprovedResultMessage =
  "There is no result with this id. Use an id of the results that the Owner approved, from the input of this step.";

export const deletedApprovedResultMessage = "This result is deleted.";

const ReadApprovedResultInput = Schema.Struct({
  resultId: Schema.String.pipe(
    Schema.annotate({
      description: "The id of the result, from the input of this step.",
    })
  ),
  part: Schema.Int.pipe(
    Schema.check(Schema.isGreaterThanOrEqualTo(1)),
    Schema.annotate({ description: "Which part to read, from 1." })
  ),
});

export const readApprovedResultTool = (
  services: RecordedToolServices,
  reads: readonly ApprovedRead[]
) =>
  recordedTool(services, {
    name: readApprovedResultToolName,
    description:
      "Read one part of the result of a read that the Owner approved for this job. Use it for the parts that the input of this step leaves out.",
    inputSchema: ReadApprovedResultInput,
    callClass: "Read",
    failureMessage: approvedResultNotReadMessage,
    work: ({ resultId, part }) => {
      const read = reads.find(({ callId }) => callId === resultId);
      if (read === undefined) {
        return Effect.fail(
          new ToolFailed({ message: unknownApprovedResultMessage })
        );
      }
      const parts = partsOfRead(read);
      if (parts.length === 0) {
        return Effect.fail(
          new ToolFailed({ message: deletedApprovedResultMessage })
        );
      }
      const text = parts[part - 1];
      return text === undefined
        ? Effect.fail(
            new ToolFailed({
              message: `This result has parts 1 to ${parts.length}.`,
            })
          )
        : Effect.succeed({ resultId, part, parts: parts.length, text });
    },
  });
