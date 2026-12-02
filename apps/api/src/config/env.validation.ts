import { z } from 'zod';

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  JWT_ACCESS_SECRET: z.string().min(1, 'JWT_ACCESS_SECRET is required'),
  FILE_TOKEN_SECRET: z.string().min(1, 'FILE_TOKEN_SECRET is required'),
  STORAGE_DIR: z.string().min(1, 'STORAGE_DIR is required'),
  WEB_URL: z.string().url('WEB_URL must be a valid URL'),
  SMTP_HOST: z.string().min(1, 'SMTP_HOST is required'),
  SMTP_PORT: z.coerce.number().int().positive(),
  SEED_PASSWORD: z.string().min(1).optional(),
  SEED_ON_EMPTY: z.enum(['true', 'false']).optional(),
  REDIS_URL: z.string().min(1, 'REDIS_URL is required'),
});

export type EnvConfig = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): EnvConfig {
  const result = envSchema.safeParse(config);
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  return result.data;
}
