import { z } from 'zod';

const logLevels = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  HOST: z.string().min(1).default('0.0.0.0'),
  DATA_DIR: z.string().min(1).default('./data'),
  LOG_LEVEL: z.enum(logLevels).default('info'),
  TRUST_PROXY: z.string().default(''),
  APP_VERSION: z.string().min(1).default('0.0.0-dev'),
  WEB_DIST_DIR: z.string().optional(),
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
  };
}
