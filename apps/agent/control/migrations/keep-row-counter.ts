const rebuiltTablePattern =
  /CREATE TABLE `__new_(?<table>\w+)` \((?<definition>[^;]*?)\);/gsu;

const counterStatementsOf = (table: string) =>
  [
    `DELETE FROM \`sqlite_sequence\` WHERE \`name\` = '__new_${table}';--> statement-breakpoint`,
    `INSERT INTO \`sqlite_sequence\`(\`name\`, \`seq\`)`,
    `SELECT '__new_${table}', \`seq\``,
    `FROM \`sqlite_sequence\``,
    `WHERE \`name\` = '${table}';--> statement-breakpoint`,
  ].join("\n");

const autoincrementTablesOf = (sql: string) =>
  [...sql.matchAll(rebuiltTablePattern)]
    .map((match) => match.groups ?? {})
    .filter(({ definition }) => definition?.includes("AUTOINCREMENT"))
    .map(({ table }) => table ?? "");

const keepsCounterOf = (sql: string, table: string) =>
  sql.includes(`'__new_${table}'`);

const dropStatementOf = (table: string) => `DROP TABLE \`${table}\`;`;

export const keepRowCounter = (sql: string) => {
  let kept = sql;
  for (const table of autoincrementTablesOf(sql)) {
    if (!keepsCounterOf(sql, table)) {
      kept = kept.replace(
        dropStatementOf(table),
        `${counterStatementsOf(table)}\n${dropStatementOf(table)}`
      );
    }
  }
  return kept;
};
