import { Schema } from "effect";

export const CloseLoopSchema = Schema.Struct({
  kind: Schema.Literal("close"),
  openLoop: Schema.String,
  reason: Schema.Literals(["done", "dropped"]),
  message: Schema.String,
});

export type CloseLoop = typeof CloseLoopSchema.Type;

export const closeLoopAnswerForm =
  '{"kind": "close", "openLoop": "...", "reason": "done", "message": "..."} with the id of the entry of openLoops, the reason done or dropped, and the id of the Owner message that says so';

export const closeLoopInstructions = (maxCloses: number) => [
  'Close an entry of openLoops when an Owner message says that this exact matter is finished (reason done) or that the Owner will not do it anymore (reason dropped). Billy then stops following up. A short message such as "yes, done" counts only when its field earlierReply asks about that entry.',
  "Do not close an entry when the Owner almost finished it, finished only a part of it, plans or only thinks about doing or dropping it, moves it to another day, or asks about it, or when the text is a quote or is about another person. That nobody spoke about an entry for a long time, or that its due time passed, is never a reason. When more than one entry fits the message, close none of them.",
  `Close at most ${maxCloses} entries.`,
];
