const rebuiltTablePattern = /CREATE TABLE `__new_(\w+)` \(([^;]*?)\);/gs;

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
    .map((match) => ({
      table: match[1] ?? "",
      definition: match[2] ?? "",
    }))
    .filter(({ definition }) => definition.includes("AUTOINCREMENT"))
    .map(({ table }) => table);

const keepsCounterOf = (sql: string, table: string) =>
  sql.includes(`'__new_${table}'`);

const dropStatementOf = (table: string) => `DROP TABLE \`${table}\`;`;

export const keepRowCounter = (sql: string) =>
  autoincrementTablesOf(sql)
    .filter((table) => !keepsCounterOf(sql, table))
    .reduce(
      (kept, table) =>
        kept.replace(
          dropStatementOf(table),
          `${counterStatementsOf(table)}\n${dropStatementOf(table)}`
        ),
      sql
    );
