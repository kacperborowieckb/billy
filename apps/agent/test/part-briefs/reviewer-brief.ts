import type {
  JobWords,
  MarkedBriefKind,
  MarkedPartBrief,
  WebPage,
} from "./marked-part-brief.ts";

export interface ReviewerBrief {
  readonly kind: MarkedBriefKind;
  readonly name: string;
  readonly request?: string;
  readonly jobWords?: readonly JobWords[];
  readonly publicResults?: readonly WebPage[];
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
