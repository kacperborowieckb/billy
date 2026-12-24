type BindValue = string | number | null;

export interface CacheDatabase {
  readonly execAsync: (source: string) => Promise<void>;
  readonly runAsync: (
    source: string,
    ...params: BindValue[]
  ) => Promise<unknown>;
  readonly getAllAsync: <Row>(
    source: string,
    ...params: BindValue[]
  ) => Promise<Row[]>;
  readonly withExclusiveTransactionAsync: (
    task: (transaction: CacheDatabase) => Promise<void>
  ) => Promise<void>;
}
