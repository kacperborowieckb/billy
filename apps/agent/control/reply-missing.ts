import { Data } from "effect";

const collapseWhitespace = (text: string) => text.replaceAll(/\s+/gu, " ");

export const replyPartsContain = (
  parts: readonly string[],
  contains: string
) => {
  const wanted = collapseWhitespace(contains);
  return [" ", ""].some((separator) =>
    collapseWhitespace(parts.join(separator)).includes(wanted)
  );
};

export class ReplyMissing extends Data.TaggedError("ReplyMissing")<{
  readonly contains: string | undefined;
  readonly reply: string;
  readonly notTakenAsReply?: readonly string[];
}> {
  override get message() {
    const problem =
      this.contains === undefined
        ? `The agent sent no reply. Reply: "${this.reply}"`
        : `The reply does not contain "${this.contains}". Reply: "${this.reply}"`;
    return this.notTakenAsReply === undefined ||
      this.notTakenAsReply.length === 0
      ? problem
      : `${problem}. Other messages that the tool did not take as the reply: ${this.notTakenAsReply.map((text) => `"${text}"`).join(", ")}`;
  }
}
