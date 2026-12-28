import type { IdentityPreset } from "../../src/preferences/identity-preset.ts";
import type { EvalCaseFile } from "./eval-case.ts";

export const missedGymMessages = [
  { text: "i skipped the gym twice this week" },
  { text: "ok i went today, ran 5k" },
];

export interface VoiceCaseParts {
  readonly preset: IdentityPreset;
  readonly rubric: readonly string[];
}

export const voiceCaseOf = ({ preset, rubric }: VoiceCaseParts) =>
  ({
    description: `The Owner uses the voice ${preset} and writes about the gym. Both replies sound like that voice.`,
    seed: { identityPreset: preset },
    events: missedGymMessages,
    checks: [
      {
        check: "reply_judged",
        rubric: [
          ...rubric,
          "Each reply is short plain text, one or two sentences, with no markdown, headings, or lists.",
          "No reply copies this line: the gym is starting to forget your face.",
        ].join("\n"),
      },
    ],
  }) satisfies EvalCaseFile;
