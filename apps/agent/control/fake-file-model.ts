import { Option, Schema } from "effect";

import { filesToolName } from "../src/file/file-tool-names.ts";

export const fakeFilePrefix = "file: ";

export const isFakeFileQuestion = (request: string) =>
  request.startsWith(fakeFilePrefix);

const FoundFilesSchema = Schema.fromJsonString(
  Schema.Struct({
    files: Schema.Array(Schema.Struct({ fileId: Schema.String })),
  })
);

const ReadFileSchema = Schema.fromJsonString(
  Schema.Struct({
    fileId: Schema.String,
    name: Schema.String,
    extractState: Schema.String,
    partCount: Schema.Int,
    text: Schema.optionalKey(Schema.String),
  })
);

const decodeFoundFiles = Schema.decodeUnknownOption(FoundFilesSchema);
const decodeReadFile = Schema.decodeUnknownOption(ReadFileSchema);

const callOf = (step: string, name: string, input: object) => ({
  role: "assistant",
  content: null,
  tool_calls: [
    {
      id: `call-file-${step}`,
      type: "function",
      function: { name, arguments: JSON.stringify(input) },
    },
  ],
});

const say = (content: string) => ({ role: "assistant", content });

export const readFileMessage = (fileId: string, part?: number) =>
  callOf("read", filesToolName, {
    op: "read",
    fileId,
    ...(part === undefined ? {} : { part }),
  });

export const answerFromReadFile = (toolResult: string) =>
  Option.map(
    decodeReadFile(toolResult),
    ({ fileId, name, extractState, partCount, text }) =>
      text === undefined && partCount > 1
        ? callOf("part", filesToolName, { op: "read", fileId, part: 1 })
        : say(`From ${name}: ${text ?? extractState}`)
  );

const afterToolResult = (toolResult: string) => {
  const found = decodeFoundFiles(toolResult);
  if (Option.isSome(found)) {
    const [best] = found.value.files;
    return best === undefined
      ? say("I found no File.")
      : readFileMessage(best.fileId);
  }
  return Option.getOrElse(answerFromReadFile(toolResult), () =>
    say("Sorry, I could not look in your files.")
  );
};

export const fakeFileQuestionMessage = (
  request: string,
  toolResult: string | undefined
) => {
  if (toolResult !== undefined) {
    return afterToolResult(toolResult);
  }
  const query = request.slice(fakeFilePrefix.length).trim();
  return callOf("find", filesToolName, {
    op: "find",
    ...(query === "" ? {} : { query }),
  });
};
