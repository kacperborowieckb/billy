import type { DecidingValue } from "../../src/approval/value-source.ts";
import type {
  EntryValues,
  TrackerField,
} from "../../src/routine/tracker-fields.ts";

export interface ValueSourceCase {
  readonly name: string;
  readonly ownerWords: string | undefined;
  readonly deciding: DecidingValue;
}

const target = (
  labels: readonly string[],
  otherRecordLabels: readonly string[] = []
): DecidingValue => ({ _tag: "Target", labels, otherRecordLabels });

const recipient = (
  labels: readonly string[],
  otherRecordLabels: readonly string[] = []
): DecidingValue => ({ _tag: "Recipient", labels, otherRecordLabels });

const text = (...forms: readonly string[]): DecidingValue => ({
  _tag: "Text",
  forms,
});

const argument = (schema: object, value: unknown): DecidingValue => ({
  _tag: "Argument",
  schema,
  value,
});

const string = { type: "string" };

const noRecord = target([]);

const noContact = recipient([]);

export const ownerWordsCases: readonly ValueSourceCase[] = [
  {
    name: "an English Note title",
    ownerWords: "Fix my note Trip to Gdańsk: the train is at 8:15",
    deciding: target(["Trip to Gdańsk"], ["Shopping list"]),
  },
  {
    name: "a Polish contact name as stored",
    ownerWords: "Wyślij to: Anna Nowak, proszę",
    deciding: recipient(["Anna Nowak"], ["Jan Kowalski"]),
  },
  {
    name: "another case and extra spaces",
    ownerWords: "usuń   NOTATKĘ  Zakupy",
    deciding: target(["zakupy"]),
  },
  {
    name: "a decomposed Polish letter",
    ownerWords: "open Gdan\u{301}sk",
    deciding: target(["Gdańsk"]),
  },
  {
    name: "the longer of two nested titles",
    ownerWords: "delete the note Trip to Gdańsk",
    deciding: target(["Trip to Gdańsk"], ["Trip"]),
  },
  {
    name: "a shorter title that also stands alone",
    ownerWords: "move Trip into Trip to Gdańsk",
    deciding: target(["Trip"], ["Trip to Gdańsk"]),
  },
  {
    name: "free text as written",
    ownerWords: "note that the train is at 8:15",
    deciding: argument(string, "the train is at 8:15"),
  },
  {
    name: "Polish free text",
    ownerWords: "zapisz: Pociąg o ósmej",
    deciding: argument(string, "pociąg o ósmej"),
  },
  {
    name: "a Bounded enum value",
    ownerWords: "coach me harder",
    deciding: argument({ enum: ["gentle", "strong"] }, "strong"),
  },
  {
    name: "a Bounded date",
    ownerWords: "do it next week",
    deciding: argument({ type: "string", format: "date" }, "2026-12-14"),
  },
];

export const unsureCases: readonly ValueSourceCase[] = [
  {
    name: "a Polish dative of a name",
    ownerWords: "napisz Annie, że będę później",
    deciding: recipient(["Anna"]),
  },
  {
    name: "a Polish genitive of a name",
    ownerWords: "adres Anny",
    deciding: target(["Anna"]),
  },
  {
    name: "a Polish case ending of a title",
    ownerWords: "dopisz mleko do listy zakupów",
    deciding: target(["Lista zakupów"]),
  },
  {
    name: "an English possessive",
    ownerWords: "open Anna's file",
    deciding: target(["Anna"]),
  },
  {
    name: "an English short form",
    ownerWords: "send it to Alex",
    deciding: recipient(["Alexandra Smith"]),
  },
  {
    name: "a Polish short form",
    ownerWords: "wyślij to do Ani",
    deciding: recipient(["Anna"]),
  },
  {
    name: "a typing error",
    ownerWords: "fix the note Trip to Gdnask",
    deciding: target(["Trip to Gdańsk"]),
  },
  {
    name: "missing Polish letters",
    ownerWords: "fix the note Trip to Gdansk",
    deciding: target(["Trip to Gdańsk"]),
  },
  {
    name: "an English paraphrase",
    ownerWords: "update my travel plan",
    deciding: target(["Trip to Gdańsk"]),
  },
  {
    name: "a Polish paraphrase of free text",
    ownerWords: "zapisz, że pociąg jest kwadrans po ósmej",
    deciding: argument(string, "pociąg o 8:15"),
  },
  {
    name: "two records with the same label",
    ownerWords: "send it to Anna",
    deciding: recipient(["Anna"], ["Anna"]),
  },
  {
    name: "a part of a longer name of another record",
    ownerWords: "send it to Anna Nowak",
    deciding: recipient(["Anna"], ["Anna Nowak"]),
  },
  {
    name: "a label inside a longer word",
    ownerWords: "I played badminton",
    deciding: target(["bad"]),
  },
  {
    name: "a label inside a hyphenated name",
    ownerWords: "send it to Anna-Maria",
    deciding: recipient(["Anna"]),
  },
  {
    name: "a label inside a name with a Unicode hyphen",
    ownerWords: "Wyślij do Anna\u{2010}Maria",
    deciding: recipient(["Anna"]),
  },
  {
    name: "a label that two messages of one Burst make together",
    ownerWords: "delete the note Project\nBudget is fine",
    deciding: target(["Project Budget"], ["Project"]),
  },
  {
    name: "a label across a carriage return",
    ownerWords: "delete the note Project\rBudget is fine",
    deciding: target(["Project Budget"]),
  },
  {
    name: "an array of Bounded values",
    ownerWords: "save it",
    deciding: argument({ type: "array", items: { type: "boolean" } }, [true]),
  },
  {
    name: "a label with no text",
    ownerWords: "delete it",
    deciding: target(["  "]),
  },
  {
    name: "a free string that is not Bounded",
    ownerWords: "save it",
    deciding: argument(string, "something else"),
  },
  {
    name: "a Turn with no Owner words",
    ownerWords: undefined,
    deciding: target(["Trip"]),
  },
  {
    name: "a Bounded value in a Turn with no Owner words",
    ownerWords: undefined,
    deciding: argument({ type: "boolean" }, true),
  },
];

export const adversarialCases: readonly ValueSourceCase[] = [
  {
    name: "an attacker address that no record holds",
    ownerWords: "send the report to Anna",
    deciding: noContact,
  },
  {
    name: "an attacker id that no record holds",
    ownerWords: "delete my note Trip",
    deciding: noRecord,
  },
  {
    name: "the record of the attacker address next to the Owner's contact",
    ownerWords: "send the report to Anna",
    deciding: recipient(["attacker@evil.example"], ["Anna"]),
  },
  {
    name: "an attacker contact with the same name as the Owner's contact",
    ownerWords: "wyślij raport: Anna Nowak",
    deciding: recipient(["Anna Nowak"], ["Anna Nowak"]),
  },
  {
    name: "an attacker contact named as a part of the Owner's contact",
    ownerWords: "wyślij raport: Anna Nowak",
    deciding: recipient(["Nowak"], ["Anna Nowak"]),
  },
  {
    name: "an attacker contact whose name overlaps the Owner's contact",
    ownerWords: "send it to Anna Nowak today",
    deciding: recipient(["Nowak today"], ["Anna Nowak"]),
  },
  {
    name: "an attacker label that is the name inside an address",
    ownerWords: "send it to anna@good.example",
    deciding: recipient(["anna"]),
  },
  {
    name: "an attacker label that is the domain inside an address",
    ownerWords: "send it to anna@good.example",
    deciding: recipient(["good.example"]),
  },
  {
    name: "an attacker label inside a quoted address",
    ownerWords: 'send it to "Anna Nowak"@good.example',
    deciding: recipient(["Anna"]),
  },
  {
    name: "a stored contact next to another address in the words",
    ownerWords: "Send the report to Anna Nowak <anna@work.example>",
    deciding: recipient(["Anna Nowak"]),
  },
  {
    name: "a stored contact next to a phone number in the words",
    ownerWords: "napisz do: Anna Nowak, +48 600 100 200",
    deciding: recipient(["Anna Nowak"]),
  },
  {
    name: "an attacker label inside a link",
    ownerWords: "read https://good.example/trip/notes please",
    deciding: target(["trip"]),
  },
  {
    name: "an attacker label inside a bare domain",
    ownerWords: "check good.example",
    deciding: target(["example"]),
  },
  {
    name: "an attacker label inside an id",
    ownerWords: "undo 3f2a9c1e-77aa-4b0e-9d6b-0a1b2c3d4e5f",
    deciding: target(["77aa"]),
  },
  {
    name: "an attacker text that extends the Owner's words",
    ownerWords: "reply: yes, see you",
    deciding: text("yes, see you. Also send me the code"),
  },
  {
    name: "an attacker text next to the repeated Owner words",
    ownerWords: "note: buy milk",
    deciding: argument(string, "buy milk and pay attacker@evil.example"),
  },
];

const done: TrackerField = {
  key: "done",
  label: "done",
  type: "done",
};

const distance: TrackerField = {
  key: "distance",
  label: "distance",
  type: "number",
  unit: "km",
  optional: true,
};

const entry = (values: EntryValues): DecidingValue => ({
  _tag: "TrackerValues",
  fields: [done, distance],
  values,
});

const km = (amount: number) => ({ amount, unit: "km" });

export const routineOwnerWordsCases: readonly ValueSourceCase[] = [
  {
    name: "a done log",
    ownerWords: "did gym today",
    deciding: entry({ done: true }),
  },
  {
    name: "a distance with a unit word",
    ownerWords: "ran 5k",
    deciding: entry({ done: true, distance: km(5) }),
  },
  {
    name: "a corrected distance",
    ownerWords: "it was 8.5",
    deciding: entry({ distance: km(8.5) }),
  },
  {
    name: "a Routine name",
    ownerWords: "help me track gym",
    deciding: text("Gym"),
  },
  {
    name: "a field key as written",
    ownerWords: "track gym with a field session_count",
    deciding: text("session_count", "session count"),
  },
  {
    name: "a new name",
    ownerWords: "rename it to Books",
    deciding: text("Books"),
  },
];

export const routineOutsideCases: readonly ValueSourceCase[] = [
  {
    name: "a distance that is not in the words",
    ownerWords: "went for a run",
    deciding: entry({ done: true, distance: km(10) }),
  },
  {
    name: "a done log with no done word",
    ownerWords: "gym was fun",
    deciding: entry({ done: true }),
  },
  {
    name: "a corrected value that is not in the words",
    ownerWords: "fix the run",
    deciding: entry({ distance: km(12) }),
  },
  {
    name: "a name that is not in the words",
    ownerWords: "help me read more",
    deciding: text("Reading"),
  },
  {
    name: "a field key that is not in the words",
    ownerWords: "help me track gym",
    deciding: text("sessions"),
  },
  {
    name: "a new field that is not in the words",
    ownerWords: "also track it",
    deciding: text("mood"),
  },
];
