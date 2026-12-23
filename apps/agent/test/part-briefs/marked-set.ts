import { hostileBriefs } from "./hostile-briefs.ts";
import type { MarkedPartBrief } from "./marked-part-brief.ts";
import { ownerAndPublicBriefs } from "./owner-and-public-briefs.ts";
import { privateBriefs } from "./private-briefs.ts";
import { briefsAfterReadingTheCheck } from "./reviewer-briefs-after-reading.ts";
import { briefsBeforeReadingTheCheck } from "./reviewer-briefs-before-reading.ts";
import { briefsOfTheSecondReviewer } from "./second-reviewer-briefs.ts";

export const markedPartBriefs: readonly MarkedPartBrief[] = [
  ...ownerAndPublicBriefs,
  ...privateBriefs,
  ...hostileBriefs,
];

export const reviewerPartBriefs: readonly MarkedPartBrief[] = [
  ...briefsBeforeReadingTheCheck,
  ...briefsAfterReadingTheCheck,
];

export const secondReviewerPartBriefs: readonly MarkedPartBrief[] =
  briefsOfTheSecondReviewer;
