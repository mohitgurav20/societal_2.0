import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function loadLocalEnvFile(): void {
  const candidates = [
    path.resolve(__dirname, '../.env'),
    path.resolve(process.cwd(), '.env'),
  ];
  for (const filePath of candidates) {
    if (!fs.existsSync(filePath)) continue;
    const lines = fs.readFileSync(filePath, 'utf-8').split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx === -1) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      const value = trimmed.slice(eqIdx + 1).trim();
      if (key && !process.env[key]) {
        process.env[key] = value;
      }
    }
    break;
  }
}

export interface ServerConfig {
  port: number;
  callTimeoutMs: number;
  maxCallRetries: number;
  slaTargetMs: number;
  simulatedLatencyScale: number;
  llmProvider: 'none' | 'openai';
  openaiApiKey?: string;
  openaiModel: string;
  twilioAccountSid?: string;
  twilioAuthToken?: string;
  twilioFromNumber?: string;
}

export function loadConfig(): ServerConfig {
  loadLocalEnvFile();
  const openaiApiKey = process.env.OPENAI_API_KEY?.trim() || undefined;
  const twilioAccountSid = process.env.TWILIO_ACCOUNT_SID?.trim() || undefined;
  const twilioAuthToken = process.env.TWILIO_AUTH_TOKEN?.trim() || undefined;
  const twilioFromNumber = process.env.TWILIO_FROM_NUMBER?.trim() || undefined;
  return {
    port: Number(process.env.PORT ?? 3001),
    callTimeoutMs: Number(process.env.CALL_TIMEOUT_MS ?? 2500),
    maxCallRetries: Number(process.env.MAX_CALL_RETRIES ?? 1),
    slaTargetMs: 5 * 60 * 1000, // 5 minutes SLA from PPT slides 8, 13, 14, 16
    simulatedLatencyScale: Number(process.env.LATENCY_SCALE ?? 1),
    llmProvider: openaiApiKey ? 'openai' : 'none',
    openaiApiKey,
    openaiModel: process.env.OPENAI_MODEL ?? 'gpt-4o-mini',
    twilioAccountSid,
    twilioAuthToken,
    twilioFromNumber,
  };
}
