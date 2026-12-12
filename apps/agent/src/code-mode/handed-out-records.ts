export class HandedOutRecords {
  readonly #ids = new Set<string>();

  add<Row extends { readonly id: string }>(rows: readonly Row[]) {
    for (const { id } of rows) {
      this.#ids.add(id);
    }
    return rows;
  }

  ids(): readonly string[] {
    return [...this.#ids];
  }
}
