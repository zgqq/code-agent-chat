import path from "node:path";
import { eq } from "drizzle-orm";
import { hashPassword } from "@/lib/auth/password";
import { DEFAULT_AGENT_KIND } from "@/lib/agents/types";
import { getDatabaseBundle } from "@/lib/db/client";
import { appSettings } from "@/lib/db/schema";

let initPromise: Promise<void> | null = null;

export function ensureDatabaseReady(): Promise<void> {
  if (!initPromise) {
    initPromise = Promise.resolve().then(() => {
      const { db, sqlite } = getDatabaseBundle();
      sqlite.exec(`
        CREATE TABLE IF NOT EXISTS app_settings (
          id INTEGER PRIMARY KEY,
          agent_kind TEXT NOT NULL DEFAULT 'qwen',
          base_url TEXT NOT NULL DEFAULT '',
          api_key TEXT NOT NULL DEFAULT '',
          model TEXT NOT NULL DEFAULT '',
          workspace_path TEXT NOT NULL DEFAULT '',
          password_hash TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS conversations (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          agent_kind TEXT NOT NULL DEFAULT 'qwen',
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS messages (
          id TEXT PRIMARY KEY,
          conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
          role TEXT NOT NULL CHECK(role IN ('user', 'assistant')),
          content TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'completed' CHECK(status IN ('completed', 'streaming', 'error')),
          error_message TEXT,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );

        CREATE INDEX IF NOT EXISTS conversations_updated_at_idx
        ON conversations(updated_at);

        CREATE INDEX IF NOT EXISTS messages_conversation_id_idx
        ON messages(conversation_id);

        CREATE INDEX IF NOT EXISTS messages_created_at_idx
        ON messages(created_at);
      `);

      const existingSettings = db.query.appSettings.findFirst({
        where: eq(appSettings.id, 1),
      }).sync();

      if (existingSettings) {
        return;
      }

      const now = Date.now();
      db.insert(appSettings).values({
        id: 1,
        agentKind: DEFAULT_AGENT_KIND,
        baseUrl: "",
        apiKey: "",
        model: "",
        workspacePath: path.resolve(process.cwd(), ".."),
        passwordHash: hashPassword("areyouok"),
        createdAt: now,
        updatedAt: now,
      }).run();
    });
  }

  return initPromise;
}
