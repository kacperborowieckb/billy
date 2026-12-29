import type { OperationTable } from "./operation-table.ts";

export const operationTables = Object.values(
  import.meta.glob<OperationTable>("./operations/*.ts", {
    query: "",
    import: "operationTable",
    eager: true,
  })
);
