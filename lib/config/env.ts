import path from "node:path";
import { z } from "zod";

const envSchema = z.object({
  SESSION_SECRET: z.string().min(1, "SESSION_SECRET is required."),
  DATABASE_PATH: z.string().trim().optional(),
});

type AppEnv = {
  sessionSecret: string;
  databasePath: string;
  sessionCookieName: string;
};

let cachedEnv: AppEnv | null = null;

export function getEnv(): AppEnv {
  if (cachedEnv) {
    return cachedEnv;
  }

  const parsedEnv = envSchema.parse(process.env);

  cachedEnv = {
    sessionSecret: parsedEnv.SESSION_SECRET,
    databasePath:
      parsedEnv.DATABASE_PATH || path.join(process.cwd(), "data", "app.db"),
    sessionCookieName: "code-agent-chat-session",
  };

  return cachedEnv;
}
