/**
 * 网络提示组件
 * - DegradedBanner：浏览器断网时显示在顶部的横幅。可以关闭；关闭后本次断网期间不再出现，网络恢复后再次断网时重新出现
 * - DegradedPage：数据服务完全不可用时的整页提示
 */
import { useState, useEffect } from 'react';
import { CloudOff, RefreshCw, Wifi, X } from 'lucide-react';
import { getSupabaseClient } from '@/supabase/client';
import { dismissOfflineBanner, resetOfflineBanner, useOfflineBannerDismissed } from '@/lib/offlineBanner';

/** 横幅文字。断网时修改会先保存在本机、联网后自动同步，所以不再说“只读” */
export const OFFLINE_BANNER_TEXT = '网络连不上：现在显示的是本机保存的数据，修改会先保存在本机，网络恢复后自动同步。';
/** 点了「重试」但仍然连不上时的提示 */
export const OFFLINE_RETRY_FAILED_TEXT = '还是没有连上，网络恢复后会自动同步';
/** 重试时最多等待的时间：超过后仍未连上，按「还是连不上」处理，不让按钮一直转圈 */
export const RETRY_TIMEOUT_MS = 8000;

/** 重试时向数据服务发一个很小的请求：请求成功表示已经连上；出错或超时都按「没有连上」处理 */
async function canReachServer(sb: NonNullable<ReturnType<typeof getSupabaseClient>>, timeoutMs: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<false>(resolve => { timer = setTimeout(() => resolve(false), timeoutMs); });
  try {
    return await Promise.race([
      sb.from('goals').select('id').limit(1).then(({ error }) => !error),
      timeout,
    ]);
  } catch {
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function DegradedBanner() {
  const [offline, setOffline] = useState(() => typeof navigator === 'undefined' ? false : !navigator.onLine);
  const [checking, setChecking] = useState(false);
  const [retryFailed, setRetryFailed] = useState(false);
  const dismissed = useOfflineBannerDismissed();

  useEffect(() => {
    // Listen for offline events
    // 每次断网都按新的一次处理：清掉上一次“重试失败”的提示
    const handleOffline = () => { setOffline(true); setRetryFailed(false); };
    // 网络恢复：清除“已关闭”状态，下次断网时横幅重新出现
    const handleOnline = () => { setOffline(false); setRetryFailed(false); resetOfflineBanner(); };
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);

    // Check if already offline
    setOffline(!navigator.onLine);
    // 重新打开页面时如果已经联网，说明上一次断网已经结束：清除“已关闭”状态，下次断网时横幅照常出现
    if (navigator.onLine) resetOfflineBanner();

    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  const handleRetry = async () => {
    setChecking(true);
    setRetryFailed(false);
    let connected = false;
    try {
      const sb = getSupabaseClient();
      // 没有配置数据服务（本机模式）时，只能看浏览器自己报告的联网状态
      connected = sb ? await canReachServer(sb, RETRY_TIMEOUT_MS) : navigator.onLine;
    } catch {
      connected = false;
    }
    setChecking(false);
    if (!connected) {
      // 仍然连不上：给出提示，用户知道修改会先保存在本机、网络恢复后自动同步
      setRetryFailed(true);
      return;
    }
    resetOfflineBanner();
    setOffline(false);
    window.location.reload();
  };

  // 已关闭时不再显示；网络恢复后关闭状态会被清除，下次断网时重新出现
  if (!offline || dismissed) return null;

  return (
    <div
      data-testid="degraded-banner"
      className="fixed top-0 left-0 right-0 z-[90] bg-amber-500 text-white px-4 py-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-sm"
    >
      <CloudOff size={16} className="flex-shrink-0" />
      <span data-testid="degraded-banner-text">{OFFLINE_BANNER_TEXT}</span>
      {/* 这块区域一直存在，重试失败的提示出现时读屏软件会读出来 */}
      <span role="status" aria-live="polite" data-testid="degraded-retry-hint" className="font-medium">
        {retryFailed ? OFFLINE_RETRY_FAILED_TEXT : ''}
      </span>
      <span className="flex items-center gap-2 flex-shrink-0">
        <button
          type="button"
          onClick={handleRetry}
          disabled={checking}
          data-testid="degraded-retry"
          className="flex items-center gap-1 px-3 py-1 bg-white/20 rounded hover:bg-white/30 transition-colors disabled:opacity-60"
        >
          <RefreshCw size={12} className={checking ? 'animate-spin' : ''} />
          重试
        </button>
        <button
          type="button"
          onClick={dismissOfflineBanner}
          data-testid="degraded-close"
          className="flex items-center gap-1 px-3 py-1 bg-white/20 rounded hover:bg-white/30 transition-colors"
        >
          <X size={12} />
          关闭
        </button>
      </span>
    </div>
  );
}

/** Supabase完全不可用时的全屏降级页面 */
export function DegradedPage() {
  const [retrying, setRetrying] = useState(false);

  const handleRetry = async () => {
    setRetrying(true);
    try {
      const sb = getSupabaseClient();
      if (sb) {
        const { error } = await sb.from('goals').select('id').limit(1);
        if (!error) {
          window.location.reload();
          return;
        }
      }
    } catch {}
    setRetrying(false);
  };

  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
      <div className="max-w-md w-full text-center">
        <div className="w-20 h-20 bg-amber-100 rounded-full flex items-center justify-center mx-auto mb-6">
          <Wifi size={36} className="text-amber-600" />
        </div>
        <h1 className="text-2xl font-bold text-gray-900 mb-3">服务暂不可用</h1>
        <p className="text-gray-500 mb-6">
          数据服务暂时无法连接，系统已切换至离线模式。<br />
          您可以查看本地缓存的数据，但无法进行修改操作。
        </p>
        <button
          onClick={handleRetry}
          disabled={retrying}
          className="inline-flex items-center gap-2 px-6 py-3 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition-colors"
        >
          <RefreshCw size={16} className={retrying ? 'animate-spin' : ''} />
          重新连接
        </button>
        <p className="text-xs text-gray-400 mt-4">
          如持续无法连接，请联系管理员 as5551238@126.com
        </p>
      </div>
    </div>
  );
}
