export interface SnapshotEntity {
  readonly entityType: string;
  readonly name: string;
  readonly table?: string;
}

export interface Snapshot {
  readonly version: string;
  readonly dialect: string;
  readonly id: string;
  readonly prevIds: readonly string[];
  readonly ddl: readonly SnapshotEntity[];
  readonly renames: readonly unknown[];
}

export interface SnapshotDelta {
  readonly removedKeys: readonly string[];
  readonly upserted: readonly SnapshotEntity[];
}

export const entityKeyOf = (entity: SnapshotEntity) =>
  `${entity.entityType}|${entity.table ?? ""}|${entity.name}`;

export const tableOf = (entity: SnapshotEntity) =>
  entity.entityType === "tables" ? entity.name : (entity.table ?? "");

const byKey = (ddl: readonly SnapshotEntity[]) =>
  new Map(ddl.map((entity) => [entityKeyOf(entity), entity]));

export const deltaBetween = (
  before: readonly SnapshotEntity[],
  after: readonly SnapshotEntity[]
): SnapshotDelta => {
  const beforeByKey = byKey(before);
  const afterByKey = byKey(after);
  return {
    removedKeys: [...beforeByKey.keys()].filter((key) => !afterByKey.has(key)),
    upserted: after.filter(
      (entity) =>
        JSON.stringify(beforeByKey.get(entityKeyOf(entity))) !==
        JSON.stringify(entity)
    ),
  };
};

export const applyDelta = (
  ddl: readonly SnapshotEntity[],
  delta: SnapshotDelta
): readonly SnapshotEntity[] => {
  const merged = byKey(ddl);
  for (const key of delta.removedKeys) {
    merged.delete(key);
  }
  for (const entity of delta.upserted) {
    merged.set(entityKeyOf(entity), entity);
  }
  return [...merged.values()];
};

export const tablesTouchedBy = (
  delta: SnapshotDelta,
  before: readonly SnapshotEntity[]
) => {
  const beforeByKey = byKey(before);
  const removed = delta.removedKeys.flatMap((key) => {
    const entity = beforeByKey.get(key);
    return entity === undefined ? [] : [entity];
  });
  return new Set([...removed, ...delta.upserted].map(tableOf));
};
