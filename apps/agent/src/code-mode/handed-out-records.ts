export class HandedOutRecords {
  readonly #ids = new Set<string>();

  addId(id: string) {
    this.#ids.add(id);
  }

  add<Row extends { readonly id: string }>(rows: readonly Row[]) {
    for (const { id } of rows) {
      this.addId(id);
    }
    return rows;
  }

  ids(): readonly string[] {
    return [...this.#ids];
  }
}
