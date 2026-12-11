export interface ContainerReads {
  readonly isReadFrom: (
    catalogId: string,
    container: string,
    id: string
  ) => boolean;
  readonly keep: (
    catalogId: string,
    container: string,
    ids: readonly string[]
  ) => void;
}

const containerKeyOf = (catalogId: string, container: string) =>
  JSON.stringify([catalogId, container]);

export const runContainerReads = (): ContainerReads => {
  const idsOfContainer = new Map<string, Set<string>>();
  return {
    isReadFrom: (catalogId, container, id) =>
      idsOfContainer.get(containerKeyOf(catalogId, container))?.has(id) ===
      true,
    keep: (catalogId, container, ids) => {
      const key = containerKeyOf(catalogId, container);
      const kept = idsOfContainer.get(key) ?? new Set<string>();
      idsOfContainer.set(key, kept);
      for (const id of ids) {
        kept.add(id);
      }
    },
  };
};
