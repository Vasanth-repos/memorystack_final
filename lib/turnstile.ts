export const TURNSTILE_MAX_TOKEN_LENGTH = 4096;
export const DEFAULT_TURNSTILE_BASE_URL = 'https://memorystack.app';

export type TurnstileBridgeMessage =
  | { type: 'verified'; token: string }
  | { type: 'expired' }
  | { type: 'error'; code?: string }
  | { type: 'loaded' };

export interface TurnstileConfig {
  siteKey: string;
  baseUrl: string;
  enabled: boolean;
}

export function getTurnstileConfig(
  env: Record<string, string | undefined> = process.env
): TurnstileConfig {
  const siteKey = (env.EXPO_PUBLIC_TURNSTILE_SITE_KEY ?? '').trim();
  const rawBase = (env.EXPO_PUBLIC_TURNSTILE_BASE_URL ?? DEFAULT_TURNSTILE_BASE_URL).trim();
  const baseUrl = /^https:\/\/[a-z0-9.-]+$/i.test(rawBase)
    ? rawBase
    : DEFAULT_TURNSTILE_BASE_URL;

  const enabled = siteKey.length > 0 && !siteKey.includes('your-turnstile');
  return { siteKey, baseUrl, enabled };
}

/**
 * Strictly parses and validates messages sent from the Turnstile WebView bridge.
 * Rejects malformed JSON, unknown event types, or oversized/empty tokens.
 */
export function parseTurnstileBridgeMessage(raw: string): TurnstileBridgeMessage | null {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 8192) {
    return null;
  }

  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return null;

    if (parsed.type === 'verified') {
      if (
        typeof parsed.token !== 'string' ||
        parsed.token.trim().length === 0 ||
        parsed.token.length > TURNSTILE_MAX_TOKEN_LENGTH
      ) {
        return null;
      }
      return { type: 'verified', token: parsed.token.trim() };
    }

    if (parsed.type === 'expired') {
      return { type: 'expired' };
    }

    if (parsed.type === 'loaded') {
      return { type: 'loaded' };
    }

    if (parsed.type === 'error') {
      const code =
        typeof parsed.code === 'string' && parsed.code.length <= 64 ? parsed.code : undefined;
      return { type: 'error', code };
    }

    return null;
  } catch {
    return null;
  }
}

export function isAllowedTurnstileUrl(url: string, baseUrl: string): boolean {
  if (!url) return false;
  if (url === 'about:blank') return true;
  const cleanBase = baseUrl.replace(/\/+$/, '');
  if (url === cleanBase || url.startsWith(`${cleanBase}/`)) return true;
  if (url.startsWith('https://challenges.cloudflare.com/')) return true;
  return false;
}

export function buildTurnstileHtml(siteKey: string): string {
  const safeSiteKey = JSON.stringify(siteKey).replace(/</g, '\\u003c');
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; style-src 'unsafe-inline'; connect-src https://challenges.cloudflare.com;" />
    <style>
      html, body {
        margin: 0;
        padding: 0;
        width: 100%;
        height: 100%;
        background: transparent;
        display: flex;
        align-items: center;
        justify-content: center;
        overflow: hidden;
      }
      #cf-turnstile-box {
        min-height: 66px;
        display: flex;
        align-items: center;
        justify-content: center;
      }
    </style>
    <script>
      function postToApp(payload) {
        try {
          if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
            window.ReactNativeWebView.postMessage(JSON.stringify(payload));
          }
        } catch (e) {}
      }
      window.onloadTurnstileCallback = function () {
        postToApp({ type: 'loaded' });
        if (!window.turnstile) {
          postToApp({ type: 'error', code: 'widget_unavailable' });
          return;
        }
        window.turnstile.render('#cf-turnstile-box', {
          sitekey: ${safeSiteKey},
          theme: 'dark',
          size: 'normal',
          callback: function (token) {
            postToApp({ type: 'verified', token: token });
          },
          'expired-callback': function () {
            postToApp({ type: 'expired' });
          },
          'error-callback': function (code) {
            postToApp({ type: 'error', code: String(code || 'challenge_error') });
          }
        });
      };
    </script>
    <script src="https://challenges.cloudflare.com/turnstile/v0/api.js?onload=onloadTurnstileCallback&render=explicit" async defer></script>
  </head>
  <body>
    <div id="cf-turnstile-box"></div>
  </body>
</html>`;
}
