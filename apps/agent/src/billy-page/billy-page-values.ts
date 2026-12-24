export const billyPagesToolName = "billy_pages";

export const pageFilePurposes = ["card", "not_shown"] as const;

export type PageFilePurpose = (typeof pageFilePurposes)[number];

export const firstPageVersion = 1;

export const pagePictureMediaType = "image/jpeg";

export const pageOpenEventPrefix = "page-open:";

export const pageUpdateEventPrefix = "page-update:";
