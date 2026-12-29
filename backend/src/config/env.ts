import dotenv from 'dotenv';

dotenv.config();

export type RazorpayMode = 'test' | 'live';

interface Config {
  port: number;
  nodeEnv: string;
  databaseUrl: string;
  jwtSecret: string;
  jwtExpiresIn: string;
  corsOrigin: string;
  rateLimitWindowMs: number;
  rateLimitMaxRequests: number;
  openaiApiKey?: string;
  logLevel: string;
  logFile: string;

  // ---- Monetization (defaults only: the live plan/trial values are stored in the database) ----
  premiumPricePaise: number;
  premiumDurationDays: number;
  freeTrialDays: number;
  renewalWindowDays: number;

  // ---- Device and session policy ----
  deviceLimit: number;
  sessionIdleTimeoutMinutes: number;
  sessionTakeoverIdleMinutes: number;
  requireRequestProof: boolean;
  deviceReplacementMaxPerDay: number;
  trialIpAlertThreshold: number;

  // ---- Razorpay ----
  razorpay: {
    keyId: string;
    keySecret: string;
    webhookSecret: string;
    mode: RazorpayMode | null;
    configured: boolean;
  };

  // ---- Notifications / AI cost control ----
  adminAlertWebhookUrl: string;
  aiTutorMaxPerHour: number;
  aiTutorMaxConcurrent: number;
}

function int(name: string, fallback: number, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max} (got "${raw}")`);
  }
  return parsed;
}

const nodeEnv = process.env.NODE_ENV || 'development';
const razorpayKeyId = (process.env.RAZORPAY_KEY_ID || '').trim();
const razorpayKeySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();
const razorpayWebhookSecret = (process.env.RAZORPAY_WEBHOOK_SECRET || '').trim();
const razorpayMode: RazorpayMode | null = razorpayKeyId.startsWith('rzp_live_')
  ? 'live'
  : razorpayKeyId.startsWith('rzp_test_')
    ? 'test'
    : null;

const config: Config = {
  port: parseInt(process.env.PORT || '3001', 10),
  nodeEnv,
  databaseUrl: process.env.DATABASE_URL || '',
  jwtSecret: process.env.JWT_SECRET || 'change-this-secret',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '72h',
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173',
  rateLimitWindowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS || '900000', 10),
  rateLimitMaxRequests: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS || '100', 10),
  openaiApiKey: process.env.OPENAI_API_KEY,
  logLevel: process.env.LOG_LEVEL || 'info',
  logFile: process.env.LOG_FILE || 'logs/app.log',

  premiumPricePaise: int('PREMIUM_PRICE_PAISE', 19900, 100),
  premiumDurationDays: int('PREMIUM_DURATION_DAYS', 90, 1, 3650),
  freeTrialDays: int('FREE_TRIAL_DAYS', 3, 0, 365),
  renewalWindowDays: int('RENEWAL_WINDOW_DAYS', 7, 0, 365),

  // The database trigger hard-caps active devices at 2; the env value may only lower it.
  deviceLimit: int('DEVICE_LIMIT', 2, 1, 2),
  // How long a signed-in device may sit unused before it is signed out.
  sessionIdleTimeoutMinutes: int('SESSION_IDLE_TIMEOUT_MINUTES', 4320, 1, 43200),
  // How long it must sit unused before the account's OTHER registered device may sign in and take over.
  sessionTakeoverIdleMinutes: int('SESSION_TAKEOVER_IDLE_MINUTES', 30, 1, 1440),
  // Every API request must carry a signature made by the device's non-extractable key (blocks copied tokens).
  requireRequestProof: process.env.REQUIRE_REQUEST_PROOF !== 'false',
  deviceReplacementMaxPerDay: int('DEVICE_REPLACEMENT_MAX_PER_DAY', 3, 1, 50),
  trialIpAlertThreshold: int('TRIAL_IP_ALERT_THRESHOLD', 5, 1, 1000),

  razorpay: {
    keyId: razorpayKeyId,
    keySecret: razorpayKeySecret,
    webhookSecret: razorpayWebhookSecret,
    mode: razorpayMode,
    configured: Boolean(razorpayKeyId && razorpayKeySecret && razorpayMode)
  },

  adminAlertWebhookUrl: (process.env.ADMIN_ALERT_WEBHOOK_URL || '').trim(),
  aiTutorMaxPerHour: int('AI_TUTOR_MAX_PER_HOUR', 40, 1, 10000),
  aiTutorMaxConcurrent: int('AI_TUTOR_MAX_CONCURRENT', 2, 1, 20)
};

// Validate required config
if (!config.databaseUrl) {
  throw new Error('DATABASE_URL is required');
}

if (!config.jwtSecret || config.jwtSecret === 'change-this-secret') {
  if (config.nodeEnv === 'production') {
    throw new Error('JWT_SECRET must be set in production');
  }
}

// ---- Razorpay configuration sanity (prevents test/live mixing and half-configured payments) ----
if (razorpayKeyId || razorpayKeySecret) {
  if (!razorpayMode) {
    throw new Error('RAZORPAY_KEY_ID must start with rzp_test_ or rzp_live_');
  }
  if (!razorpayKeySecret) {
    throw new Error('RAZORPAY_KEY_SECRET is required when RAZORPAY_KEY_ID is set');
  }
  if (config.nodeEnv === 'production') {
    if (razorpayMode === 'test' && process.env.RAZORPAY_ALLOW_TEST_MODE_IN_PRODUCTION !== 'true') {
      throw new Error(
        'Razorpay TEST keys are configured while NODE_ENV=production. Use rzp_live_ keys, or set RAZORPAY_ALLOW_TEST_MODE_IN_PRODUCTION=true for a staging deployment.'
      );
    }
    if (!razorpayWebhookSecret) {
      throw new Error('RAZORPAY_WEBHOOK_SECRET is required in production when Razorpay is configured');
    }
  }
}
if (config.nodeEnv === 'development' && config.razorpay.configured && !razorpayWebhookSecret) {
  console.warn('[config] RAZORPAY_WEBHOOK_SECRET is not set: webhooks will be rejected until it is configured.');
}

export default config;
