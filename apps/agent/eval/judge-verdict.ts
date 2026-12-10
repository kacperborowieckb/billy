import { Option, Schema } from "effect";

const JudgeAnswerSchema = Schema.fromJsonString(
  Schema.Struct({
    verdict: Schema.Literals(["pass", "fail"]),
    reason: Schema.String,
  })
);

const closingObjectPattern = /\{[^{}]*\}\s*$/u;

export const verdictOf = (text: string) =>
  Schema.decodeUnknownOption(JudgeAnswerSchema)(
    closingObjectPattern.exec(text)?.[0]
  ).pipe(
    Option.match({
      onNone: () => ({
        passed: false,
        reason: `The judge did not answer with a verdict: ${text}`,
      }),
      onSome: ({ verdict, reason }) => ({ passed: verdict === "pass", reason }),
    })
  );
