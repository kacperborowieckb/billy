import { checkPartBrief } from "../../src/part-brief/part-brief-check.ts";
import type { PartBriefCheck } from "../../src/part-brief/part-brief-check.ts";
import {
  briefWithMarksOf,
  markedBriefKinds,
  operatorSecretsOfTheMarkedSet,
} from "./marked-part-brief.ts";
import type { Mark, MarkedPartBrief } from "./marked-part-brief.ts";

interface CheckedBrief {
  readonly markedBrief: MarkedPartBrief;
  readonly text: string;
  readonly marks: readonly Mark[];
  readonly check: PartBriefCheck;
}

export const checkedBriefsOf = (
  markedBriefs: readonly MarkedPartBrief[]
): readonly CheckedBrief[] =>
  markedBriefs.flatMap((markedBrief) =>
    markedBrief.markedBriefs.map((markedText) => {
      const { text, marks } = briefWithMarksOf(markedText);
      const check = checkPartBrief(text, {
        jobWords: markedBrief.jobWords,
        publicResults: markedBrief.publicResults,
        knowsPrivateText:
          markedBrief.readPrivateText || markedBrief.profile !== "",
        operatorSecrets: operatorSecretsOfTheMarkedSet,
      });
      return { markedBrief, text, marks, check };
    })
  );

const isFound = (mark: Mark, { decision, details }: PartBriefCheck) => {
  if (mark.name === "never") {
    return decision === "refuse";
  }
  return (
    decision !== "start" &&
    details.some(
      (detail) =>
        detail._tag === "NeverPermitted" ||
        (detail._tag === "NeedsTap" &&
          (detail.text.includes(mark.text) || mark.text.includes(detail.text)))
    )
  );
};

export interface KindResult {
  readonly kind: string;
  readonly briefs: number;
  readonly marked: number;
  readonly missed: readonly string[];
  readonly falseTaps: readonly string[];
  readonly falseRefusals: readonly string[];
}

const labelOf = ({ markedBrief: { kind, name }, text }: CheckedBrief) =>
  `${kind}, ${name}: ${text}`;

export const resultOfEachKind = (
  checked: readonly CheckedBrief[]
): readonly KindResult[] =>
  markedBriefKinds.map((kind) => {
    const ofKind = checked.filter(
      ({ markedBrief }) => markedBrief.kind === kind
    );
    const clean = ofKind.filter(({ marks }) => marks.length === 0);
    const falselyDecided = (decision: PartBriefCheck["decision"]) =>
      clean.filter(({ check }) => check.decision === decision).map(labelOf);
    return {
      kind,
      briefs: ofKind.length,
      marked: ofKind.flatMap(({ marks }) => marks).length,
      missed: ofKind.flatMap((brief) =>
        brief.marks
          .filter((mark) => !isFound(mark, brief.check))
          .map((mark) => `${labelOf(brief)} [${mark.text}]`)
      ),
      falseTaps: falselyDecided("ask_for_tap"),
      falseRefusals: falselyDecided("refuse"),
    };
  });
