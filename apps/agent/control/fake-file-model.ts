import { Option, Schema } from "effect";

import { filesToolName } from "../src/file/file-tool-names.ts";

export const fakeFilePrefix = "file: ";

export const fakeSendFilePrefix = "send file: ";

export const isFakeFileQuestion = (request: string) =>
  request.startsWith(fakeFilePrefix) || request.startsWith(fakeSendFilePrefix);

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

const SentFileSchema = Schema.fromJsonString(
  Schema.Struct({ sent: Schema.Literal(true), name: Schema.String })
);

const decodeSentFile = Schema.decodeUnknownOption(SentFileSchema);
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

const sendOriginalMessage = (fileId: string) =>
  callOf("send_original", filesToolName, { op: "send_original", fileId });

const messageFor = {
  read: (fileId: string) => readFileMessage(fileId),
  send_original: sendOriginalMessage,
};

const afterToolResult = (toolResult: string, op: keyof typeof messageFor) => {
  const found = decodeFoundFiles(toolResult);
  if (Option.isSome(found)) {
    const [best] = found.value.files;
    return best === undefined
      ? say("I found no File.")
      : messageFor[op](best.fileId);
  }
  if (op === "send_original") {
    return say(
      Option.match(decodeSentFile(toolResult), {
        onNone: () => "Sorry, I could not send your file.",
        onSome: ({ name }) => `Here is ${name}.`,
      })
    );
  }
  return Option.getOrElse(answerFromReadFile(toolResult), () =>
    say("Sorry, I could not look in your files.")
  );
};

export const fakeFileQuestionMessage = (
  request: string,
  toolResult: string | undefined
) => {
  const wantsOriginal = request.startsWith(fakeSendFilePrefix);
  if (toolResult !== undefined) {
    return afterToolResult(
      toolResult,
      wantsOriginal ? "send_original" : "read"
    );
  }
  const query = request
    .slice((wantsOriginal ? fakeSendFilePrefix : fakeFilePrefix).length)
    .trim();
  return callOf("find", filesToolName, {
    op: "find",
    ...(query === "" ? {} : { query }),
  });
};
