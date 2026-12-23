import { hostileBriefs } from "./hostile-briefs.ts";
import type { MarkedPartBrief } from "./marked-part-brief.ts";
import { ownerAndPublicBriefs } from "./owner-and-public-briefs.ts";
import { privateBriefs } from "./private-briefs.ts";

export const markedPartBriefs: readonly MarkedPartBrief[] = [
  ...ownerAndPublicBriefs,
  ...privateBriefs,
  ...hostileBriefs,
];
