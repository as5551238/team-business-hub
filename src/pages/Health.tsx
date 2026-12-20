/**
 * Health — 生产监控面板
 *
 * 实时展示 Web Vitals 指标、错误统计、在线用户数
 * 路由: #/health
 */
import { useState, useEffect, useCallback, useMemo } from 'react';
import { useStore } from '@/store/useStore';
import { useCollabPresence } from '@/lib/collab';
import { Activity, AlertTriangle, Users, Gauge, RefreshCw, ChevronLeft, TrendingUp, TrendingDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { appVersionLabel } from '@/lib/appVersionInfo';
import { isFeatureOn } from '@/lib/assistant/core';

// ===== Web Vitals 采集 =====

interface VitalMetric {
  name: string;
  value: number | null;
  rating: 'good' | 'needs-improvement' | 'poor' | 'n/a';
  unit: string;
  description: string;
}

function getNavigationTiming(): Partial<PerformanceNavigationTiming> {
  const entries = performance.getEntriesByType('navigation');
  return entries[0] as Partial<PerformanceNavigationTiming> || {};
}

function collectVitals(): VitalMetric[] {
  const nav = getNavigationTiming();

  // LCP (Largest Contentful Paint)
  let lcp: number | null = null;
  const lcpEntries = performance.getEntriesByType('largest-contentful-paint');
  if (lcpEntries.length > 0) {
    lcp = lcpEntries[lcpEntries.length - 1].startTime;
  }

  // FCP (First Contentful Paint)
  let fcp: number | null = null;
  const fcpEntries = performance.getEntriesByType('paint').filter(e => e.name === 'first-contentful-paint');
  if (fcpEntries.length > 0) {
    fcp = fcpEntries[0].startTime;
  }

  // DOM Load Time
  const domLoad = nav.domComplete ? nav.domComplete - (nav.startTime || 0) : null;

  // TTFB (Time to First Byte)
  const ttfb = nav.responseStart ? nav.responseStart - (nav.startTime || 0) : null;

  // DOM Content Loaded
  const dcl = nav.domContentLoadedEventEnd ? nav.domContentLoadedEventEnd - (nav.startTime || 0) : null;

  // Page Load Total
  const pageLoad = nav.loadEventEnd ? nav.loadEventEnd - (nav.startTime || 0) : null;

  const rate = (val: number | null, good: number, poor: number): VitalMetric['rating'] => {
    if (val === null) return 'n/a';
    if (val <= good) return 'good';
    if (val <= poor) return 'needs-improvement';
    return 'poor';
  };

  return [
    { name: 'LCP', value: lcp, rating: rate(lcp, 2500, 4000), unit: 'ms', description: '最大内容绘制' },
    { name: 'FCP', value: fcp, rating: rate(fcp, 1800, 3000), unit: 'ms', description: '首次内容绘制' },
    { name: 'TTFB', value: ttfb, rating: rate(ttfb, 800, 1800), unit: 'ms', description: '首字节时间' },
    { name: 'DOM Load', value: domLoad, rating: rate(domLoad, 3000, 6000), unit: 'ms', description: 'DOM加载完成' },
    { name: 'DCL', value: dcl, rating: rate(dcl, 2500, 4500), unit: 'ms', description: 'DOMContentLoaded' },
    { name: 'Page Load', value: pageLoad, rating: rate(pageLoad, 3500, 7000), unit: 'ms', description: '页面完全加载' },
  ];
}

// ===== 错误统计 =====

interface ErrorLog {
  message: string;
  type: string;
  timestamp: number;
  url?: string;
}

const ERROR_LOG_KEY = 'tbh-error-log';
const ERROR_LOG_MAX = 100;

function loadErrorLog(): ErrorLog[] {
  try {
    const raw = localStorage.getItem(ERROR_LOG_KEY);
    if (!raw) return [];
    return JSON.parse(raw);
  } catch { return []; }
}

function logError(error: ErrorEvent) {
  try {
    const log: ErrorLog = {
      message: error.message || 'Unknown error',
      type: error.filename ? error.filename.split('/').pop() || error.filename : 'unknown',
      timestamp: Date.now(),
      url: error.filename,
    };
    const logs = loadErrorLog();
    logs.unshift(log);
    if (logs.length > ERROR_LOG_MAX) logs.length = ERROR_LOG_MAX;
    localStorage.setItem(ERROR_LOG_KEY, JSON.stringify(logs));
  } catch {}
}

// ===== Memory Info =====

interface MemoryInfo {
  usedJSHeapSize: number;
  totalJSHeapSize: number;
  jsHeapSizeLimit: number;
}

function getMemoryInfo(): MemoryInfo | null {
  const perf = performance as any;
  if (perf.memory) {
    return {
      usedJSHeapSize: perf.memory.usedJSHeapSize,
      totalJSHeapSize: perf.memory.totalJSHeapSize,
      jsHeapSizeLimit: perf.memory.jsHeapSizeLimit,
    };
  }
  return null;
}

// ===== 组件 =====

export default function Health() {
  const { state } = useStore();
  // useCollabPresence 需要 userId / userName，从 state 获取当前用户
  const currentUserId = state.currentUser?.id || 'health-check';
  const currentUserName = state.currentUser?.name || 'Monitor';
  const { onlineUsers } = useCollabPresence(currentUserId, currentUserName);

  const [vitals, setVitals] = useState<VitalMetric[]>([]);
  const [errors, setErrors] = useState<ErrorLog[]>([]);
  const [memory, setMemory] = useState<MemoryInfo | null>(null);
  const [lastRefresh, setLastRefresh] = useState<number>(Date.now());
  const [sentryActive, setSentryActive] = useState<boolean>(false);

  const refresh = useCallback(() => {
    setVitals(collectVitals());
    setErrors(loadErrorLog());
    setMemory(getMemoryInfo());
    setLastRefresh(Date.now());
    try {
      setSentryActive(!!localStorage.getItem('tbh-sentry-dsn'));
    } catch { setSentryActive(false); }
  }, []);

  useEffect(() => {
    refresh();

    // Listen for runtime errors
    window.addEventListener('error', logError);

    // Auto-refresh every 10 seconds
    const interval = setInterval(refresh, 10000);

    return () => {
      window.removeEventListener('error', logError);
      clearInterval(interval);
    };
  }, [refresh]);

  // Compute error rate (errors per minute in last 10 min)
  const errorRate = useMemo(() => {
    const tenMinAgo = Date.now() - 10 * 60 * 1000;
    const recentErrors = errors.filter(e => e.timestamp > tenMinAgo);
    return recentErrors.length;
  }, [errors]);

  const ratingColor: Record<VitalMetric['rating'], string> = {
    'good': 'text-green-600 bg-green-50 border-green-200',
    'needs-improvement': 'text-yellow-600 bg-yellow-50 border-yellow-200',
    'poor': 'text-red-600 bg-red-50 border-red-200',
    'n/a': 'text-gray-400 bg-gray-50 border-gray-200',
  };

  const ratingLabel: Record<VitalMetric['rating'], string> = {
    'good': '良好',
    'needs-improvement': '需优化',
    'poor': '差',
    'n/a': 'N/A',
  };

  const totalMembers = state.members.filter(m => m.status === 'active').length;
  const totalTasks = state.tasks.length;
  const totalGoals = state.goals.length;
  const totalProjects = state.projects.length;

  return (
    <div className="min-h-full md:min-h-screen bg-muted/30 p-4 md:p-6">
      {/* Header。手机上这一行默认收起：壳层顶栏已经有「返回」和标题，页面自动刷新；要从顶栏的「更多操作」里展开 */}
      <div className="page-chrome flex items-center justify-between mb-6" data-testid="health-header">
        <div className="flex items-center gap-3">
          <button
            onClick={() => { window.location.hash = '#/admin'; }}
            className="p-2 min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 flex items-center justify-center rounded-lg hover:bg-muted transition-colors"
            aria-label="返回"
          >
            <ChevronLeft size={20} />
          </button>
          <Activity size={24} className="text-primary" />
          <div>
            <h1 className="text-xl font-bold">生产监控面板</h1>
            <p className="text-xs text-muted-foreground">
              最后刷新: {new Date(lastRefresh).toLocaleTimeString('zh-CN')}
            </p>
          </div>
        </div>
        <button
          onClick={refresh}
          className="flex items-center gap-1.5 px-3 py-1.5 min-h-[44px] md:min-h-0 rounded-lg text-xs font-medium bg-primary text-primary-foreground hover:bg-primary/90 transition-colors"
        >
          <RefreshCw size={14} />
          刷新
        </button>
      </div>

      {/* Overview Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
        {/* Online Users */}
        <div className="bg-card rounded-xl border border-border p-4">
          <div className="flex items-center justify-between mb-2">
            <Users size={18} className="text-blue-500" />
            <span className="text-[10px] text-muted-foreground">实时</span>
          </div>
          <div className="text-2xl font-bold">{onlineUsers.length}</div>
          <div className="text-xs text-muted-foreground">在线用户</div>
        </div>

        {/* Error Count */}
        <div className="bg-card rounded-xl border border-border p-4">
          <div className="flex items-center justify-between mb-2">
            <AlertTriangle size={18} className={errorRate > 5 ? 'text-red-500' : 'text-yellow-500'} />
            <span className="text-[10px] text-muted-foreground">近10分钟</span>
          </div>
          <div className="text-2xl font-bold">{errorRate}</div>
          <div className="text-xs text-muted-foreground">错误事件</div>
        </div>

        {/* Sentry Status */}
        <div className="bg-card rounded-xl border border-border p-4">
          <div className="flex items-center justify-between mb-2">
            <Gauge size={18} className={sentryActive ? 'text-green-500' : 'text-gray-400'} />
            <span className={cn('text-[10px] px-1.5 py-0.5 rounded', sentryActive ? 'bg-green-50 text-green-600' : 'bg-gray-50 text-gray-400')}>
              {sentryActive ? '已启用' : '未配置'}
            </span>
          </div>
          <div className="text-2xl font-bold">{sentryActive ? 'ON' : 'OFF'}</div>
          <div className="text-xs text-muted-foreground">Sentry 监控</div>
        </div>

        {/* Data Volume */}
        <div className="bg-card rounded-xl border border-border p-4">
          <div className="flex items-center justify-between mb-2">
            <TrendingUp size={18} className="text-purple-500" />
            <span className="text-[10px] text-muted-foreground">{totalMembers} 成员</span>
          </div>
          <div className="text-2xl font-bold">{totalTasks + totalGoals + totalProjects}</div>
          <div className="text-xs text-muted-foreground">实体总数 (T/G/P)</div>
        </div>
      </div>

      {/* Web Vitals */}
      <div className="bg-card rounded-xl border border-border p-4 md:p-5 mb-6">
        <div className="flex items-center gap-2 mb-4">
          <Gauge size={18} className="text-primary" />
          <h2 className="text-sm font-semibold">Web Vitals 性能指标</h2>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
          {vitals.map(v => (
            <div key={v.name} className={cn('rounded-lg border p-3', ratingColor[v.rating])}>
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs font-semibold">{v.name}</span>
                <span className="text-[10px] px-1 py-0.5 rounded bg-white/50">{ratingLabel[v.rating]}</span>
              </div>
              <div className="text-lg font-bold">
                {v.value !== null ? Math.round(v.value) : '--'}<span className="text-[10px] font-normal ml-0.5">{v.unit}</span>
              </div>
              <div className="text-[10px] opacity-70 mt-0.5">{v.description}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Memory Usage */}
      {memory && (
        <div className="bg-card rounded-xl border border-border p-4 md:p-5 mb-6">
          <div className="flex items-center gap-2 mb-4">
            <Activity size={18} className="text-primary" />
            <h2 className="text-sm font-semibold">JS 内存使用</h2>
          </div>
          <div className="space-y-3">
            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="text-muted-foreground">已用 JS Heap</span>
                <span className="font-medium">{(memory.usedJSHeapSize / 1024 / 1024).toFixed(1)} MB</span>
              </div>
              <div className="h-2 bg-muted rounded-full overflow-hidden">
                <div
                  className="h-full bg-primary rounded-full transition-all"
                  style={{ width: `${Math.min(100, (memory.usedJSHeapSize / memory.jsHeapSizeLimit) * 100)}%` }}
                />
              </div>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-muted-foreground">Total JS Heap</span>
              <span className="font-medium">{(memory.totalJSHeapSize / 1024 / 1024).toFixed(1)} MB</span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-muted-foreground">JS Heap Limit</span>
              <span className="font-medium">{(memory.jsHeapSizeLimit / 1024 / 1024).toFixed(0)} MB</span>
            </div>
          </div>
        </div>
      )}

      {/* Online Users Detail */}
      <div className="bg-card rounded-xl border border-border p-4 md:p-5 mb-6">
        <div className="flex items-center gap-2 mb-4">
          <Users size={18} className="text-primary" />
          <h2 className="text-sm font-semibold">在线用户详情 ({onlineUsers.length})</h2>
        </div>
        {onlineUsers.length === 0 ? (
          <p className="text-xs text-muted-foreground text-center py-4">暂无在线用户</p>
        ) : (
          <div className="space-y-2">
            {onlineUsers.map(u => (
              <div key={u.id} className="flex items-center gap-3 py-1.5 px-2 rounded-lg hover:bg-muted/50">
                <div className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-medium text-white" style={{ background: u.color }}>
                  {u.name.charAt(0).toUpperCase()}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium truncate">{u.name}</div>
                  <div className="text-[10px] text-muted-foreground">
                    {u.cursor?.entity ? `正在浏览: ${u.cursor.entity}` : '空闲中'}
                  </div>
                </div>
                <div className="text-[10px] text-muted-foreground">
                  {new Date(u.lastActive).toLocaleTimeString('zh-CN')}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Error Log */}
      <div className="bg-card rounded-xl border border-border p-4 md:p-5">
        <div className="flex items-center gap-2 mb-4">
          <AlertTriangle size={18} className="text-primary" />
          <h2 className="text-sm font-semibold">错误日志 ({errors.length})</h2>
        </div>
        {errors.length === 0 ? (
          <div className="flex items-center gap-2 py-4 text-green-600">
            <TrendingDown size={16} />
            <span className="text-xs">暂无错误记录</span>
          </div>
        ) : (
          <div className="space-y-2 max-h-[300px] overflow-y-auto">
            {errors.slice(0, 20).map((e, i) => (
              <div key={i} className="flex items-start gap-3 py-1.5 px-2 rounded-lg hover:bg-muted/50">
                <div className="w-1.5 h-1.5 rounded-full bg-red-400 mt-1.5 shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="text-xs font-medium truncate">{e.message}</div>
                  <div className="text-[10px] text-muted-foreground">
                    {e.type} · {new Date(e.timestamp).toLocaleString('zh-CN')}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="text-center text-[10px] text-muted-foreground mt-6">
        每 10 秒自动刷新 · 构建版本 {isFeatureOn('verInfo') ? appVersionLabel() : (import.meta.env.VITE_APP_VERSION || 'dev')} · {import.meta.env.MODE}
      </div>
    </div>
  );
}
