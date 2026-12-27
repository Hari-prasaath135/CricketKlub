import { z } from 'zod';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1).default('redis://localhost:6379'),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  WS_ALLOWED_ORIGINS: z.string().default('http://localhost:5173'),
  JWT_SECRET: z.string().min(16),
  JWT_ACCESS_TTL: z.string().default('15m'),
  JWT_REFRESH_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  SIMULATOR_ENABLED: z
    .string()
    .optional()
    .transform((v) => v !== 'false'),
  SIMULATOR_INTERVAL_MS: z.coerce.number().int().min(500).max(3000).default(2500),
  SIMULATOR_DEFAULT_OVERS: z.coerce.number().int().min(1).max(20).default(3),
  SIMULATOR_COOLDOWN_MS: z.coerce.number().int().min(1000).max(60000).default(5000),
  AI_PROVIDER: z
    .enum(['mock', 'gemini', 'groq', 'openrouter', 'bedrock'])
    .default('mock'),
  AI_API_KEY: z.string().optional().default(''),
  AI_MODEL: z.string().optional().default(''),
  AI_TIMEOUT_MS: z.coerce.number().int().min(1000).max(30000).default(8000),
  GROQ_STT_MODEL: z.string().optional().default('whisper-large-v3-turbo'),
  SARVAM_API_KEY: z.string().optional().default(''),
  SARVAM_TTS_MODEL: z.string().optional().default('bulbul:v3'),
  SARVAM_TTS_SPEAKER: z.string().optional().default('simran'),
  SARVAM_TTS_LANGUAGE: z.string().optional().default('en-IN'),
});

export type AppEnv = z.infer<typeof EnvSchema>;

let cachedEnv: AppEnv | null = null;

export function getEnv(): AppEnv {
  if (cachedEnv) return cachedEnv;
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `${i.path.join('.')}: ${i.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  cachedEnv = parsed.data;
  return cachedEnv;
}

export function resetEnvCache(): void {
  cachedEnv = null;
}
