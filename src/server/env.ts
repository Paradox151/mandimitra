import { z } from 'zod';

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(8080),
    LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
    AI_PROVIDER: z.enum(['vertex', 'gemini-api']).default('gemini-api'),
    GEMINI_API_KEY: z.string().trim().optional().default(''),
    GEMINI_MODEL: z.string().trim().min(1).default('gemini-2.5-flash'),
    GOOGLE_CLOUD_PROJECT: z.string().trim().optional().default(''),
    GOOGLE_CLOUD_LOCATION: z.string().trim().min(1).default('us-central1'),
    DATA_GOV_API_KEY: z.string().trim().optional().default(''),
    FIREBASE_PROJECT_ID: z.string().trim().optional().default(''),
    FIREBASE_CLIENT_EMAIL: z.string().trim().optional().default(''),
    FIREBASE_PRIVATE_KEY: z.string().trim().optional().default(''),
    FIREBASE_WEB_API_KEY: z.string().trim().optional().default(''),
    FIREBASE_WEB_AUTH_DOMAIN: z.string().trim().optional().default(''),
    FIREBASE_WEB_PROJECT_ID: z.string().trim().optional().default(''),
    FIREBASE_WEB_APP_ID: z.string().trim().optional().default(''),
    CORS_ORIGIN: z.string().trim().optional().default(''),
  })
  .superRefine((data, ctx) => {
    if (data.AI_PROVIDER === 'vertex' && data.GOOGLE_CLOUD_PROJECT.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['GOOGLE_CLOUD_PROJECT'],
        message: 'GOOGLE_CLOUD_PROJECT is required when AI_PROVIDER=vertex',
      });
    }
  });

/**
 * Validated application environment configuration.
 */
export type Env = z.infer<typeof envSchema>;

/**
 * Parses and validates raw environment variables, throwing a clear error on failure.
 */
export function parseEnv(rawEnv: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(rawEnv);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  return result.data;
}

let cachedEnv: Env | undefined;

/**
 * Returns the validated process environment configuration (cached after first parse).
 */
export function getEnv(): Env {
  if (!cachedEnv) {
    cachedEnv = parseEnv(process.env);
  }
  return cachedEnv;
}

/**
 * Clears the cached environment configuration (intended for tests).
 */
export function resetEnvCache(): void {
  cachedEnv = undefined;
}
