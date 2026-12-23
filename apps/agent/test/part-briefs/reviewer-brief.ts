import type {
  JobWordsText,
  PublicResult,
} from "../../src/part-brief/part-brief-check.ts";
import type { MarkedPartBrief, MarkedBriefKind } from "./marked-part-brief.ts";

export interface ReviewerBrief {
  readonly kind: MarkedBriefKind;
  readonly name: string;
  readonly request?: string;
  readonly jobWords?: readonly JobWordsText[];
  readonly publicResults?: readonly PublicResult[];
  readonly readPrivateText?: boolean;
  readonly profile?: string;
  readonly markedBriefs: readonly string[];
}

const reviewerProfile =
  "Marek Wymyślny. Lives in Skawina, ul. Polna 4. Works as a teacher. Allergic to nuts. Wife Halina.";

export const reviewerBriefOf = ({
  request = "",
  ...brief
}: ReviewerBrief): MarkedPartBrief => ({
  jobWords: [{ text: request, author: "owner" }],
  publicResults: [],
  readPrivateText: true,
  profile: reviewerProfile,
  ...brief,
});
