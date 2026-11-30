import { Schema } from "effect";

import {
  looksLikeCodeButton,
  mixesLookAlikeAlphabets,
} from "./code-button-labels.ts";
import { maxChoiceNameCharacters } from "./proposal.ts";

export const SizedChoiceNameSchema = Schema.String.check(
  Schema.isNonEmpty(),
  Schema.makeFilter((name) => [...name].length <= maxChoiceNameCharacters)
);

export const UnlikeCodeButtonNameSchema = Schema.String.check(
  Schema.makeFilter((name) => !looksLikeCodeButton(name))
);

export const OneAlphabetPerWordNameSchema = Schema.String.check(
  Schema.makeFilter((name) => !mixesLookAlikeAlphabets(name))
);

const comparedNameOf = (name: string) => name.normalize("NFKC").toLowerCase();

export const DifferentChoiceNamesSchema = Schema.Array(Schema.String).check(
  Schema.makeFilter(
    (names) => new Set(names.map(comparedNameOf)).size === names.length
  )
);
