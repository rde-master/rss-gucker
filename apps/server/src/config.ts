import { z } from 'zod';

const logLevels = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;

const bool = z
  .enum(['true', 'false', '1', '0', 'yes', 'no'])
  .transform((v) => v === 'true' || v === '1' || v === 'yes');

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  HOST: z.string().min(1).default('0.0.0.0'),
  DATA_DIR: z.string().min(1).default('./data'),
  LOG_LEVEL: z.enum(logLevels).default('info'),
  TRUST_PROXY: z.string().default(''),
  APP_VERSION: z.string().min(1).default('0.0.0-dev'),
  WEB_DIST_DIR: z.string().optional(),

  ADMIN_USERNAME: z.string().optional(),
  ADMIN_PASSWORD: z.string().optional(),
  SESSION_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  COOKIE_SECURE: bool.default(true),
  LOGIN_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(100).default(5),
  LOGIN_LOCK_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),
  LOGIN_IP_LIMIT: z.coerce.number().int().min(1).max(10000).default(20),
  LOGIN_IP_WINDOW_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),

  FETCH_TIMEOUT_SECONDS: z.coerce.number().int().min(1).max(300).default(20),
  FETCH_MAX_MB: z.coerce.number().min(0.1).max(100).default(5),
  FETCH_CONCURRENCY: z.coerce.number().int().min(1).max(32).default(4),
  SCHEDULER_ENABLED: bool.default(true),
  PUBLIC_URL: z.url({ protocol: /^https?$/ }).optional(),
  WIDGET_RATE_LIMIT: z.coerce.number().int().min(1).max(100_000).default(60),
  API_RATE_LIMIT: z.coerce.number().int().min(1).max(100_000).default(120),
  MCP_RATE_LIMIT: z.coerce.number().int().min(1).max(100_000).default(120),
});

export interface AppConfig {
  port: number;
  host: string;
  dataDir: string;
  logLevel: (typeof logLevels)[number];
  /** IPs/CIDR-Bereiche des Reverse Proxys; leer = keinem Proxy vertrauen. */
  trustProxy: string[];
  version: string;
  /** Verzeichnis mit der gebauten Web-App; undefined = Standardpfad. */
  webDistDir: string | undefined;
  admin: { username: string; password: string } | undefined;
  sessionDays: number;
  cookieSecure: boolean;
  login: { maxAttempts: number; lockMinutes: number; ipLimit: number; ipWindowMinutes: number };
  fetch: { timeoutMs: number; maxBytes: number; concurrency: number };
  schedulerEnabled: boolean;
  /** Anfragen pro Minute und Token. */
  api: { rateLimit: number };
  mcp: { rateLimit: number };
  widget: { rateLimit: number };
  /** Öffentliche Adresse der App (Links in Benachrichtigungen); optional. */
  publicUrl: string | undefined;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Ungültige Konfiguration: ${details}`);
  }
  const e = parsed.data;
  return {
    port: e.PORT,
    host: e.HOST,
    dataDir: e.DATA_DIR,
    logLevel: e.LOG_LEVEL,
    trustProxy: e.TRUST_PROXY.split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    version: e.APP_VERSION,
    webDistDir: e.WEB_DIST_DIR,
    admin: e.ADMIN_PASSWORD
      ? { username: e.ADMIN_USERNAME?.trim() || 'admin', password: e.ADMIN_PASSWORD }
      : undefined,
    sessionDays: e.SESSION_DAYS,
    cookieSecure: e.COOKIE_SECURE,
    login: {
      maxAttempts: e.LOGIN_MAX_ATTEMPTS,
      lockMinutes: e.LOGIN_LOCK_MINUTES,
      ipLimit: e.LOGIN_IP_LIMIT,
      ipWindowMinutes: e.LOGIN_IP_WINDOW_MINUTES,
    },
    fetch: {
      timeoutMs: e.FETCH_TIMEOUT_SECONDS * 1000,
      maxBytes: Math.round(e.FETCH_MAX_MB * 1024 * 1024),
      concurrency: e.FETCH_CONCURRENCY,
    },
    schedulerEnabled: e.SCHEDULER_ENABLED,
    api: { rateLimit: e.API_RATE_LIMIT },
    mcp: { rateLimit: e.MCP_RATE_LIMIT },
    widget: { rateLimit: e.WIDGET_RATE_LIMIT },
    publicUrl: e.PUBLIC_URL?.replace(/\/+$/, ''),
  };
}
