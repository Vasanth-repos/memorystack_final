import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTurnstileHtml,
  DEFAULT_TURNSTILE_BASE_URL,
  getTurnstileConfig,
  isAllowedTurnstileUrl,
  parseTurnstileBridgeMessage,
  TURNSTILE_MAX_TOKEN_LENGTH,
} from '../lib/turnstile.ts';

test('getTurnstileConfig validates siteKey and enforces HTTPS baseUrl', () => {
  assert.deepEqual(getTurnstileConfig({}), {
    siteKey: '',
    baseUrl: DEFAULT_TURNSTILE_BASE_URL,
    enabled: false,
  });

  assert.equal(
    getTurnstileConfig({ EXPO_PUBLIC_TURNSTILE_SITE_KEY: 'your-turnstile-site-key' }).enabled,
    false
  );

  const valid = getTurnstileConfig({
    EXPO_PUBLIC_TURNSTILE_SITE_KEY: '0x4AAAAAAATestSiteKey',
    EXPO_PUBLIC_TURNSTILE_BASE_URL: 'http://insecure.example.com',
  });
  assert.equal(valid.enabled, true);
  assert.equal(valid.baseUrl, DEFAULT_TURNSTILE_BASE_URL);

  const customHttps = getTurnstileConfig({
    EXPO_PUBLIC_TURNSTILE_SITE_KEY: '0x4AAAAAAATestSiteKey',
    EXPO_PUBLIC_TURNSTILE_BASE_URL: 'https://auth.memorystack.app',
  });
  assert.equal(customHttps.baseUrl, 'https://auth.memorystack.app');
});

test('parseTurnstileBridgeMessage validates bridge payloads strictly', () => {
  assert.deepEqual(parseTurnstileBridgeMessage(JSON.stringify({ type: 'verified', token: ' tok_123 ' })), {
    type: 'verified',
    token: 'tok_123',
  });
  assert.deepEqual(parseTurnstileBridgeMessage(JSON.stringify({ type: 'expired' })), {
    type: 'expired',
  });
  assert.deepEqual(parseTurnstileBridgeMessage(JSON.stringify({ type: 'loaded' })), {
    type: 'loaded',
  });
  assert.deepEqual(parseTurnstileBridgeMessage(JSON.stringify({ type: 'error', code: '110200' })), {
    type: 'error',
    code: '110200',
  });

  // Reject invalid / dangerous inputs
  assert.equal(parseTurnstileBridgeMessage(''), null);
  assert.equal(parseTurnstileBridgeMessage('{bad-json'), null);
  assert.equal(parseTurnstileBridgeMessage(JSON.stringify({ type: 'verified', token: '   ' })), null);
  assert.equal(
    parseTurnstileBridgeMessage(
      JSON.stringify({ type: 'verified', token: 'a'.repeat(TURNSTILE_MAX_TOKEN_LENGTH + 1) })
    ),
    null
  );
  assert.equal(parseTurnstileBridgeMessage(JSON.stringify({ type: 'eval', code: 'alert(1)' })), null);
  assert.equal(parseTurnstileBridgeMessage('x'.repeat(9000)), null);
});

test('buildTurnstileHtml includes strict CSP and escapes siteKey safely', () => {
  const html = buildTurnstileHtml('0x4AAA"</script><script>alert(1)</script>');
  assert.ok(html.includes('Content-Security-Policy'));
  assert.ok(html.includes('https://challenges.cloudflare.com/turnstile/v0/api.js'));
  assert.ok(!html.includes('</script><script>alert(1)'));
  assert.ok(html.includes('\\u003c/script>'));
});

test('isAllowedTurnstileUrl blocks external and unsafe schemes', () => {
  const base = 'https://memorystack.app';
  assert.equal(isAllowedTurnstileUrl('about:blank', base), true);
  assert.equal(isAllowedTurnstileUrl('https://memorystack.app', base), true);
  assert.equal(isAllowedTurnstileUrl('https://memorystack.app/', base), true);
  assert.equal(isAllowedTurnstileUrl('https://challenges.cloudflare.com/turnstile/v0/api.js', base), true);

  assert.equal(isAllowedTurnstileUrl('https://evil.example.com', base), false);
  assert.equal(isAllowedTurnstileUrl('https://memorystack.app.evil.com', base), false);
  assert.equal(isAllowedTurnstileUrl('file:///etc/passwd', base), false);
  assert.equal(isAllowedTurnstileUrl('javascript:alert(1)', base), false);
  assert.equal(isAllowedTurnstileUrl('intent://scan', base), false);
});
