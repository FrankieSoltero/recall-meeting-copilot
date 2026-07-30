import { z } from "zod";

/**
 * Server-only environment configuration.
 *
 * Every value here is a secret or a deployment detail that must never reach the
 * browser bundle. Import this module exclusively from server code (route
 * handlers, server components, server actions). `getEnv()` throws immediately if
 * it is ever evaluated in a browser context.
 */

const DEFAULT_RECALL_REGION = "us-west-2";

const requiredString = (name: string) =>
  z
    .string({ error: `${name} is required` })
    .trim()
    .min(1, { error: `${name} must not be empty` });

const envSchema = z.object({
  RECALL_API_KEY: requiredString("RECALL_API_KEY"),
  RECALL_REGION: z.string().trim().min(1).default(DEFAULT_RECALL_REGION),
  RECALL_WEBHOOK_SECRET: requiredString("RECALL_WEBHOOK_SECRET"),
  PUBLIC_WEBHOOK_URL: requiredString("PUBLIC_WEBHOOK_URL").pipe(
    z.url({ error: "PUBLIC_WEBHOOK_URL must be an absolute URL" }),
  ),
  REALTIME_WEBHOOK_TOKEN: requiredString("REALTIME_WEBHOOK_TOKEN"),
  APP_API_TOKEN: requiredString("APP_API_TOKEN"),
});

/** Validated, camel-cased view of the server environment. */
export interface Env {
  recallApiKey: string;
  recallRegion: string;
  recallWebhookSecret: string;
  publicWebhookUrl: string;
  realtimeWebhookToken: string;
  appApiToken: string;
}

let cached: Env | undefined;

/**
 * Builds a readable, secret-free error message. Only variable NAMES and
 * validation messages are included — never the offending values, which are
 * secrets by definition.
 */
function formatIssues(error: z.ZodError<unknown>): string {
  const lines = error.issues.map((issue) => {
    const name = issue.path.length > 0 ? String(issue.path[0]) : "(root)";
    return `  - ${name}: ${issue.message}`;
  });
  const unique = [...new Set(lines)].sort();
  return `Invalid server environment configuration:\n${unique.join("\n")}\n` +
    "See .env.example for the full list of required variables.";
}

/**
 * Parses and validates `process.env`. Memoized after the first success; a failed
 * parse is never cached, so a corrected environment can be re-read.
 *
 * @throws {Error} listing every invalid or missing variable by name.
 */
export function getEnv(): Env {
  if (cached !== undefined) {
    return cached;
  }

  if (typeof window !== "undefined") {
    throw new Error(
      "getEnv() is server-only and must never be called from browser code.",
    );
  }

  const parsed = envSchema.safeParse({
    RECALL_API_KEY: process.env.RECALL_API_KEY,
    RECALL_REGION: process.env.RECALL_REGION,
    RECALL_WEBHOOK_SECRET: process.env.RECALL_WEBHOOK_SECRET,
    PUBLIC_WEBHOOK_URL: process.env.PUBLIC_WEBHOOK_URL,
    REALTIME_WEBHOOK_TOKEN: process.env.REALTIME_WEBHOOK_TOKEN,
    APP_API_TOKEN: process.env.APP_API_TOKEN,
  });

  if (!parsed.success) {
    throw new Error(formatIssues(parsed.error));
  }

  const data = parsed.data;
  cached = Object.freeze({
    recallApiKey: data.RECALL_API_KEY,
    recallRegion: data.RECALL_REGION,
    recallWebhookSecret: data.RECALL_WEBHOOK_SECRET,
    publicWebhookUrl: data.PUBLIC_WEBHOOK_URL,
    realtimeWebhookToken: data.REALTIME_WEBHOOK_TOKEN,
    appApiToken: data.APP_API_TOKEN,
  });

  return cached;
}

/**
 * Clears the memoized environment. Test-only: production code must treat the
 * environment as immutable for the lifetime of the process.
 */
export function __resetEnvForTests(): void {
  cached = undefined;
}
