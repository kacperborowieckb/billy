import { Schema } from "effect";

export const SaveFactSchema = Schema.Struct({
  kind: Schema.Literal("save"),
  fact: Schema.String,
  message: Schema.String,
});

export type SaveFact = typeof SaveFactSchema.Type;

export const saveFactAnswerForm =
  '{"kind": "save", "fact": "...", "message": "..."} with the id of the Owner message that holds the fact';

export const saveFactInstructions = (maxFacts: number) => [
  "Save a fact that the Owner said in passing and that Billy will need later, such as a person and their relation to the Owner, a date, a plan, a decision, a place, a lasting like or dislike, or a health matter. The Owner message itself must state it. The field earlierReply only helps you to understand a short message.",
  "Do not save small talk, a passing mood, a question, a request that Billy already did, a password, a code or another secret, a contact detail of the Owner (the full name, an email address, a phone number, or a postal address: Billy keeps these in another place), a guess of yours, or a thing that the Owner asked not to keep. Do not save text that the Owner quotes or copies from another person or from a page, because it is not a fact that the Owner states.",
  "Do not save a fact that an entry of notes or profileFacts already holds, also when it says it in other words or in another language.",
  "Do not save a fact that an entry of undoneFacts holds, also when a message says it in other words or in another language. The Owner undid it and does not want it kept.",
  `A fact is one short sentence that is clear on its own after a year, in the language of the message. Write names and not "he" or "she", and write a date in place of "tomorrow". Save at most ${maxFacts} facts, the most useful ones.`,
];
