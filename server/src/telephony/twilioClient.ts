import type { ServerConfig } from '../config.js';

export interface OutboundCallResult {
  mode: 'twilio_live' | 'setup_required';
  to: string;
  status: string;
  callSid?: string;
  message: string;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function isTwilioConfigured(config: ServerConfig): boolean {
  return Boolean(
    config.twilioAccountSid && config.twilioAuthToken && config.twilioFromNumber,
  );
}

const TRIAL_FALLBACK_TWIML_URL =
  'https://webhooks.twilio.com/v1/Voice/Template/voice_speech_recognition';

async function sendTwilioCall(
  config: ServerConfig,
  endpoint: string,
  auth: string,
  params: Record<string, string>,
) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams(params).toString(),
  });
  const json = (await response.json().catch(() => ({}))) as {
    sid?: string;
    status?: string;
    message?: string;
  };
  return { ok: response.ok, status: response.status, json };
}

/**
 * Places a real outbound phone call via Twilio's REST API using Node's built-in
 * fetch (no extra SDK dependency needed). Requires:
 *   TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER
 *
 * On Twilio trial accounts, inline `Twiml` is often blocked with:
 * "trial accounts have limited parameter access". When that happens we
 * automatically fall back to the `Url` parameter so trial test calls ring.
 */
export async function placeTwilioTestCall(
  config: ServerConfig,
  toNumber: string,
  spokenMessage: string,
): Promise<OutboundCallResult> {
  const cleaned = toNumber.replace(/\s+/g, '');
  if (!/^\+?[1-9]\d{7,14}$/.test(cleaned)) {
    throw new Error(
      'Enter a valid phone number in international format (e.g., +919845000108).',
    );
  }
  const e164 = cleaned.startsWith('+') ? cleaned : `+${cleaned}`;

  if (!isTwilioConfigured(config)) {
    return {
      mode: 'setup_required',
      to: e164,
      status: 'twilio_not_configured',
      message:
        'Twilio credentials are not set yet. Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_FROM_NUMBER in your PowerShell session and restart the server to place a real call to this number.',
    };
  }

  const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(
    config.twilioAccountSid!,
  )}/Calls.json`;

  const auth = Buffer.from(
    `${config.twilioAccountSid!}:${config.twilioAuthToken!}`,
  ).toString('base64');

  const customUrl = process.env.TWILIO_TWIML_URL?.trim();
  const twiml = `<Response><Say voice="alice">${escapeXml(spokenMessage)}</Say></Response>`;

  let attempt = await sendTwilioCall(
    config,
    endpoint,
    auth,
    customUrl
      ? { To: e164, From: config.twilioFromNumber!, Url: customUrl }
      : { To: e164, From: config.twilioFromNumber!, Twiml: twiml },
  );

  let usedTrialFallback = false;
  const errText = (attempt.json.message ?? '').toLowerCase();
  if (
    !attempt.ok &&
    !customUrl &&
    (errText.includes('trial') || errText.includes('disallowed parameters'))
  ) {
    usedTrialFallback = true;
    attempt = await sendTwilioCall(config, endpoint, auth, {
      To: e164,
      From: config.twilioFromNumber!,
      Url: TRIAL_FALLBACK_TWIML_URL,
    });
  }

  if (!attempt.ok) {
    throw new Error(
      attempt.json.message ?? `Twilio call failed (${attempt.status})`,
    );
  }

  return {
    mode: 'twilio_live',
    to: e164,
    status: attempt.json.status ?? 'queued',
    callSid: attempt.json.sid,
    message: usedTrialFallback
      ? `Real outbound call queued to ${e164} (SID: ${attempt.json.sid ?? 'pending'}) using Twilio trial-safe webhook URL (inline TwiML requires a paid account or TWILIO_TWIML_URL).`
      : `Real outbound call queued to ${e164} (SID: ${attempt.json.sid ?? 'pending'}).`,
  };
}
