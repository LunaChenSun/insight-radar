import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import fs from "node:fs";
import path from "node:path";
import * as schema from "./schema";
import { databasePath } from "@/lib/env";

export type AppDatabase = BetterSQLite3Database<typeof schema>;

export function createDatabase(filePath: string) {
  if (filePath !== ":memory:") fs.mkdirSync(path.dirname(path.resolve(filePath)), { recursive: true });
  const sqlite = new Database(filePath);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");
  const database = drizzle(sqlite, { schema });
  return { db: database, sqlite };
}

const globalForDb = globalThis as unknown as {
  opinionDb?: AppDatabase;
  opinionSqlite?: Database.Database;
};

export const sqlite = globalForDb.opinionSqlite ?? (globalForDb.opinionSqlite = createDatabase(databasePath).sqlite);
export const db: AppDatabase = globalForDb.opinionDb ?? (globalForDb.opinionDb = drizzle(sqlite, { schema }));

export function runMigrations() {
  const migrationsFolder = path.resolve(process.cwd(), "drizzle");
  if (fs.existsSync(migrationsFolder)) migrate(db, { migrationsFolder });
}

export { schema };
