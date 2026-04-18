import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import {
  drizzle,
  type BetterSQLite3Database,
} from "drizzle-orm/better-sqlite3";
import * as schema from "@/lib/db/schema";
import { getEnv } from "@/lib/config/env";

export type AppDatabase = BetterSQLite3Database<typeof schema>;

type DatabaseBundle = {
  sqlite: Database.Database;
  db: AppDatabase;
};

declare global {
  var __codeAgentChatDbBundle: DatabaseBundle | undefined;
}

export function getDatabaseBundle(): DatabaseBundle {
  if (globalThis.__codeAgentChatDbBundle) {
    return globalThis.__codeAgentChatDbBundle;
  }

  const databasePath = getEnv().databasePath;
  mkdirSync(dirname(databasePath), { recursive: true });

  const sqlite = new Database(databasePath);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");

  const db = drizzle(sqlite, { schema });
  const bundle = { sqlite, db };
  globalThis.__codeAgentChatDbBundle = bundle;
  return bundle;
}

export function getDatabase(): AppDatabase {
  return getDatabaseBundle().db;
}

export function createMemoryDatabase(): DatabaseBundle {
  const sqlite = new Database(":memory:");
  sqlite.pragma("foreign_keys = ON");

  return {
    sqlite,
    db: drizzle(sqlite, { schema }),
  };
}
