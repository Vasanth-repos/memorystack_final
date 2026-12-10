import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { ShieldCheck } from 'lucide-react-native';
import {
  buildTurnstileHtml,
  getTurnstileConfig,
  isAllowedTurnstileUrl,
  parseTurnstileBridgeMessage,
} from '../lib/turnstile';

interface TurnstileWidgetProps {
  resetKey: number;
  onTokenChange: (token: string | null) => void;
}

export function TurnstileWidget({ resetKey, onTokenChange }: TurnstileWidgetProps) {
  const config = useMemo(() => getTurnstileConfig(), []);
  const [status, setStatus] = useState<'loading' | 'ready' | 'verified' | 'error'>('loading');
  const [localRetry, setLocalRetry] = useState(0);

  const html = useMemo(() => buildTurnstileHtml(config.siteKey), [config.siteKey]);

  if (!config.enabled) {
    return null;
  }

  const handleMessage = (event: WebViewMessageEvent) => {
    const msg = parseTurnstileBridgeMessage(event.nativeEvent.data);
    if (!msg) return;

    if (msg.type === 'loaded') {
      setStatus(prev => (prev === 'verified' ? prev : 'ready'));
    } else if (msg.type === 'verified') {
      setStatus('verified');
      onTokenChange(msg.token);
    } else if (msg.type === 'expired') {
      setStatus('ready');
      onTokenChange(null);
    } else if (msg.type === 'error') {
      setStatus('error');
      onTokenChange(null);
    }
  };

  const handleRetry = () => {
    setStatus('loading');
    onTokenChange(null);
    setLocalRetry(k => k + 1);
  };

  return (
    <View style={s.container}>
      <View style={s.header}>
        <ShieldCheck size={14} color={status === 'verified' ? '#34D399' : '#9D88FF'} />
        <Text style={s.headerText}>
          {status === 'verified'
            ? 'Human verification complete'
            : 'Verify you are human (Cloudflare)'}
        </Text>
      </View>

      {status === 'error' ? (
        <View style={s.errorBox}>
          <Text style={s.errorText}>Could not load verification widget. Check internet connection.</Text>
          <Pressable style={s.retryBtn} onPress={handleRetry}>
            <Text style={s.retryText}>Retry check</Text>
          </Pressable>
        </View>
      ) : (
        <View style={s.webWrap}>
          {status === 'loading' && (
            <View style={s.loaderOverlay}>
              <ActivityIndicator size="small" color="#9D88FF" />
              <Text style={s.loaderText}>Loading security check…</Text>
            </View>
          )}
          <WebView
            key={`${resetKey}-${localRetry}`}
            source={{ html, baseUrl: config.baseUrl }}
            originWhitelist={['https://challenges.cloudflare.com', config.baseUrl, 'about:blank']}
            setSupportMultipleWindows={false}
            onShouldStartLoadWithRequest={req => isAllowedTurnstileUrl(req.url, config.baseUrl)}
            onMessage={handleMessage}
            onError={() => {
              setStatus('error');
              onTokenChange(null);
            }}
            onHttpError={() => {
              setStatus('error');
              onTokenChange(null);
            }}
            javaScriptEnabled
            domStorageEnabled={false}
            thirdPartyCookiesEnabled={false}
            allowFileAccess={false}
            allowUniversalAccessFromFileURLs={false}
            mixedContentMode="never"
            scrollEnabled={false}
            style={s.webview}
          />
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  container: {
    marginTop: 14,
    marginBottom: 4,
    borderRadius: 14,
    backgroundColor: '#0F172A',
    borderWidth: 1,
    borderColor: '#1E293B',
    padding: 10,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 8,
  },
  headerText: {
    color: '#CBD5E1',
    fontSize: 11.5,
    fontWeight: '700',
  },
  webWrap: {
    height: 76,
    width: '100%',
    overflow: 'hidden',
    borderRadius: 10,
    backgroundColor: '#0B1120',
    position: 'relative',
  },
  webview: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  loaderOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#0B1120',
  },
  loaderText: {
    color: '#94A3B8',
    fontSize: 12,
    fontWeight: '600',
  },
  errorBox: {
    paddingVertical: 10,
    alignItems: 'center',
    gap: 8,
  },
  errorText: {
    color: '#FCA5A5',
    fontSize: 12,
    textAlign: 'center',
  },
  retryBtn: {
    backgroundColor: '#6C4EF5',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 8,
  },
  retryText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '700',
  },
});
