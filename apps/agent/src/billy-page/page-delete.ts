export interface PageDelete {
  readonly pageId: string;
  readonly deletedAt: string;
  readonly morePageIds?: readonly string[];
}

export type PageIdsToDelete = readonly [string, ...string[]];

export const pageIdsOfDelete = ({
  pageId,
  morePageIds = [],
}: Pick<PageDelete, "pageId" | "morePageIds">): PageIdsToDelete => [
  pageId,
  ...morePageIds,
];

export const deletedSeveralPages = (
  deleted: Pick<PageDelete, "pageId" | "morePageIds">
) => pageIdsOfDelete(deleted).length > 1;
