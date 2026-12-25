import { readFileSync, readdirSync } from "node:fs";

const files = readdirSync(new URL("../migrations/", import.meta.url))
  .filter((name) => name.endsWith(".sql"))
  .sort();

for (const file of files) {
  const sql = readFileSync(new URL(`../migrations/${file}`, import.meta.url), "utf8").trim();
  if (!sql) throw new Error(`Migration is empty: ${file}`);
  // Strip SQL single-line comments before scanning for destructive statements
  const stripped = sql.replace(/--[^\n]*/g, "");
  if (/\b(DROP\s+DATABASE|DROP\s+SCHEMA|DROP\s+TABLE|TRUNCATE\s+TABLE|TRUNCATE\s+\w+)\b/i.test(stripped)) {
    throw new Error(`Destructive DDL/truncate is forbidden in migrations: ${file}`);
  }
  if (/\bDELETE\s+FROM\s+\w+\s*(?:;|$)/i.test(stripped)) {
    throw new Error(`Unscoped DELETE FROM is forbidden in migrations: ${file}`);
  }
}

console.log(`Validated ${files.length} ordered SQL migration files.`);
