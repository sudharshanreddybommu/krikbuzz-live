import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Load backend/.env first, then fall back to repo root .env without overriding
dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

function toInt(val, fallback) {
  const n = Number.parseInt(val, 10);
  return Number.isFinite(n) ? n : fallback;
}

function toBool(val, fallback) {
  if (val === undefined || val === '') return fallback;
  return ['true', '1', 'yes', 'on'].includes(String(val).toLowerCase());
}

export const config = {
  port: toInt(process.env.PORT, 4000),
  nodeEnv: process.env.NODE_ENV || 'development',
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173,https://krikbuzz-live-1-bkr9.onrender.com',
  allowedOrigins: process.env.ALLOWED_ORIGINS || '',
  jwtSecret: process.env.JWT_SECRET || 'krikbuzz-dev-secret-change-in-production',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  databaseUrl: process.env.DATABASE_URL || '',
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
  autoStartSimulator: toBool(process.env.AUTO_START_SIMULATOR, true),
  simulatorIntervalMs: Math.max(500, Math.min(3000, toInt(process.env.SIMULATOR_INTERVAL_MS, 2500))),
  demoOvers: Math.max(1, Math.min(20, toInt(process.env.DEMO_OVERS, 6))),
  adminEmail: process.env.ADMIN_EMAIL || 'admin@krikbuzz.live',
  adminPassword: process.env.ADMIN_PASSWORD || 'admin123',
  adminName: process.env.ADMIN_NAME || 'Match Admin',
  demoUserEmail: process.env.DEMO_USER_EMAIL || 'fan@krikbuzz.live',
  demoUserPassword: process.env.DEMO_USER_PASSWORD || 'fan123',
  demoUserName: process.env.DEMO_USER_NAME || 'Cricket Fan',
  chatRateLimitMax: Math.max(1, toInt(process.env.CHAT_RATE_LIMIT_MAX, 5)),
  chatRateLimitWindowMs: Math.max(1000, toInt(process.env.CHAT_RATE_LIMIT_WINDOW_MS, 10000)),
  askRateLimitMax: Math.max(1, toInt(process.env.ASK_RATE_LIMIT_MAX, 10)),
  askRateLimitWindowMs: Math.max(1000, toInt(process.env.ASK_RATE_LIMIT_WINDOW_MS, 30000)),
};
