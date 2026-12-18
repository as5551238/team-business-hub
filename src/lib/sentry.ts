/**
 * Sentry 初始化 — 前端异常监控
 * DSN 从环境变量或 localStorage 读取，未配置则静默跳过
 */
import * as Sentry from '@sentry/react';
import { isFeatureOnNoMaster } from '@/lib/assistant/core';

const SENTRY_DSN_KEY = 'tbh-sentry-dsn';
// 构建时通过环境变量 VITE_SENTRY_DSN 提供的上报地址；只有「线上错误上报」开关打开时才使用。
const SENTRY_DEFAULT_DSN = (import.meta.env.VITE_SENTRY_DSN as string | undefined) ?? '';

export function initSentry() {
  const dsn = (() => {
    try { return localStorage.getItem(SENTRY_DSN_KEY) || (isFeatureOnNoMaster('errReport') ? SENTRY_DEFAULT_DSN : ''); } catch { return ''; }
  })();
  if (!dsn) {
    console.info('[Sentry] No DSN configured, skipping init');
    return;
  }
  Sentry.init({
    dsn,
    integrations: [
      Sentry.browserTracingIntegration(),
      Sentry.replayIntegration({ maskAllText: true, blockAllMedia: true }),
    ],
    tracesSampleRate: 0.1, // 10% of transactions
    replaysSessionSampleRate: 0, // No session replays by default
    replaysOnErrorSampleRate: 1.0, // 100% on error
    environment: import.meta.env.MODE || 'production',
    release: 'tbh@' + (typeof __APP_VERSION__ !== 'undefined' && __APP_VERSION__ ? __APP_VERSION__ : 'dev'),
    beforeSend(event) {
      // Don't send events in development
      if (import.meta.env.DEV) return null;
      return event;
    },
  });
  console.info('[Sentry] Initialized');
}

/** Capture an exception manually */
export function captureException(error: unknown, context?: Record<string, unknown>) {
  Sentry.captureException(error, { extra: context });
}

/** Set Sentry user context for error tracking */
export function setSentryUser(userId: string, userName?: string) {
  Sentry.setUser({ id: userId, username: userName });
}

/** Clear Sentry user context on logout */
export function clearSentryUser() {
  Sentry.setUser(null);
}
