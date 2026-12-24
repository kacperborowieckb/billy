export const billyPagesToolName = "billy_pages";

export const pageFilePurposes = ["card"] as const;

export type PageFilePurpose = (typeof pageFilePurposes)[number];

export const firstPageVersion = 1;

export const pagePictureMediaType = "image/jpeg";

export const pageOpenEventPrefix = "page-open:";
