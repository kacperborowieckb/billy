export const billyPagesToolName = "billy_pages";

export const pageFilePurposes = [
  "card",
  "not_shown",
  "copy",
  "unfinished",
] as const;

export type PageFilePurpose = (typeof pageFilePurposes)[number];

export type FinishedPagePurpose = Exclude<PageFilePurpose, "unfinished">;

export const firstPageVersion = 1;

export const pagePictureMediaType = "image/jpeg";

export const pageOpenEventPrefix = "page-open:";

export const pageUpdateEventPrefix = "page-update:";
