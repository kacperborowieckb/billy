import { DatabaseSync } from "node:sqlite";

interface Trigger {
  readonly name: string;
  readonly sql: string;
}

const rebuiltTablePattern = /ALTER TABLE `__new_(?<table>\w+)` RENAME TO/gu;

const statementEnd = ";--> statement-breakpoint\n";

const rebuiltTablesOf = (sql: string) =>
  [...sql.matchAll(rebuiltTablePattern)].map(
    (match) => match.groups?.table ?? ""
  );

const triggersAfter = (migrations: readonly string[]) => {
  const database = new DatabaseSync(":memory:");
  for (const migration of migrations) {
    database.exec(migration);
  }
  const triggers = database
    .prepare("SELECT name, sql FROM sqlite_master WHERE type = 'trigger'")
    .all() as unknown as readonly Trigger[];
  database.close();
  return triggers;
};

const names = (trigger: Trigger, table: string) =>
  new RegExp(`\\b${table}\\b`, "iu").test(trigger.sql);

const dropStatementOf = ({ name }: Trigger) =>
  `DROP TRIGGER \`${name}\`${statementEnd}`;

export const keepTriggers = (
  sql: string,
  earlierMigrations: readonly string[]
) => {
  const rebuilt = rebuiltTablesOf(sql);
  if (rebuilt.length === 0) {
    return sql;
  }
  const affected = triggersAfter(earlierMigrations).filter((trigger) =>
    rebuilt.some((table) => names(trigger, table))
  );
  if (affected.length === 0) {
    return sql;
  }
  const drops = affected.map(dropStatementOf).join("");
  const creates = affected.map((trigger) => trigger.sql).join(statementEnd);
  return `${drops}${sql.trimEnd()}--> statement-breakpoint\n${creates};\n`;
};
