import { Schema } from "effect";

export const AskFactSchema = Schema.Struct({
  kind: Schema.Literal("ask"),
  profileFact: Schema.String,
  message: Schema.String,
});

export type AskFact = typeof AskFactSchema.Type;

export const askFactAnswerForm =
  '{"kind": "ask", "profileFact": "...", "message": "..."} with the id of the entry of profileFacts and the id of the Owner message that contradicts it';

export const askFactInstructions = [
  "Ask about an entry of profileFacts when an Owner message says something that cannot be true together with it, so the entry is probably out of date, such as a new job, a move, or a relation that ended. Code then asks the Owner one question on another day. The entry stays as it is until the Owner answers.",
  "Do not ask when the message only seems to contradict the entry: a plan or a wish that is not decided, a joke, an exception for one day, a trip, something about another person, a quoted text, or a detail that can be true at the same time. Ask about at most one entry, the most important one.",
];
