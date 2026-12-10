import { HttpError } from './errors.ts';

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const MAX_TOKEN_LENGTH = 4096;

export interface TurnstileVerifyResult {
  success: boolean;
  hostname?: string;
  'error-codes'?: string[];
}

/**
 * Verifies a Cloudflare Turnstile token server-side against siteverify.
 * Fails closed when TURNSTILE_SECRET_KEY is configured and verification fails.
 */
export async function verifyTurnstileToken(
  token: unknown,
  remoteIp?: string | null
): Promise<void> {
  const secret = Deno.env.get('TURNSTILE_SECRET_KEY')?.trim();
  if (!secret) {
    // Turnstile Edge enforcement is disabled until TURNSTILE_SECRET_KEY is set.
    return;
  }

  if (typeof token !== 'string') {
    throw new HttpError(400, 'Human verification token is required.');
  }

  const cleanToken = token.trim();
  if (!cleanToken || cleanToken.length > MAX_TOKEN_LENGTH) {
    throw new HttpError(400, 'Human verification token is invalid.');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);

  try {
    const body = new URLSearchParams();
    body.set('secret', secret);
    body.set('response', cleanToken);
    if (remoteIp && remoteIp.trim()) {
      body.set('remoteip', remoteIp.trim());
    }

    const res = await fetch(SITEVERIFY_URL, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });

    if (!res.ok) {
      throw new HttpError(502, 'Bot protection verification is temporarily unavailable.');
    }

    const result = (await res.json()) as TurnstileVerifyResult;
    if (!result?.success) {
      throw new HttpError(403, 'Human verification failed. Please complete the check again.');
    }

    const expectedHostname = Deno.env.get('TURNSTILE_EXPECTED_HOSTNAME')?.trim().toLowerCase();
    if (expectedHostname && result.hostname?.trim().toLowerCase() !== expectedHostname) {
      throw new HttpError(403, 'Human verification failed. Please complete the check again.');
    }
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(502, 'Bot protection verification failed.');
  } finally {
    clearTimeout(timer);
  }
}
