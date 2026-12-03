/**
 * InstallFunnelPanel — 安装转化漏斗看板（P2，2026-12-03）
 *
 * 读取 lib/pwaInstall 本地漏斗数据（tbh-install-funnel，环形 100 条），
 * 展示：曝光 → 点击/关闭 → 引导查看 → 更多抽屉点击 → 完成安装 五级转化。
 * 数据全部来自本设备 localStorage（设计上零网络噪音），看板随刷新实时更新。
 */
import { useMemo, useState } from 'react';
import { Smartphone, TrendingUp, RotateCcw, Info } from 'lucide-react';
import { getInstallFunnel, clearInstallFunnel, type InstallFunnelEvent } from '@/lib/pwaInstall';

type StageKey = 'banner_exposure' | 'banner_click' | 'banner_dismiss' | 'guide_view' | 'more_sheet_click' | 'install_complete';

const STAGE_META: Record<StageKey, { label: string; desc: string }> = {
  banner_exposure: { label: '横幅曝光', desc: '安装横幅展示给用户' },
  banner_click: { label: '横幅点击安装', desc: '点击「立即安装/查看步骤」' },
  banner_dismiss: { label: '横幅关闭', desc: '点击「暂不需要」（7 天冷却）' },
  guide_view: { label: '查看分步引导', desc: 'iOS/鸿蒙/微信分步指引展开' },
  more_sheet_click: { label: '更多抽屉安装点击', desc: '从「更多」抽屉主动唤起' },
  install_complete: { label: '完成安装', desc: 'appinstalled 事件确认' },
};

export function InstallFunnelPanel() {
  const [tick, setTick] = useState(0); // 手动刷新计数
  const events: InstallFunnelEvent[] = useMemo(() => getInstallFunnel(), [tick]);

  const counts = useMemo(() => {
    const c: Record<StageKey, number> = {
      banner_exposure: 0, banner_click: 0, banner_dismiss: 0,
      guide_view: 0, more_sheet_click: 0, install_complete: 0,
    };
    for (const e of events) if (e.stage in c) c[e.stage] += 1;
    return c;
  }, [events]);

  const exposure = counts.banner_exposure || 0;
  const pct = (n: number) => (exposure > 0 ? Math.round((n / exposure) * 100) : 0);
  const rows: StageKey[] = ['banner_exposure', 'banner_click', 'banner_dismiss', 'guide_view', 'more_sheet_click', 'install_complete'];

  return (
    <div className="bg-card rounded-xl border border-border shadow-sm p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold flex items-center gap-2"><Smartphone size={16} className="text-primary" />安装转化漏斗（本设备）</h3>
          <p className="text-xs text-muted-foreground mt-1 flex items-center gap-1">
            <Info size={11} />数据存于本机 localStorage（环形保留最近 100 条），零网络上报
          </p>
        </div>
        <div className="flex gap-1.5">
          <button onClick={() => setTick(t => t + 1)} className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs border border-border text-muted-foreground hover:bg-muted transition-colors" title="重新读取本机漏斗数据">
            <TrendingUp size={13} />刷新
          </button>
          <button onClick={() => { if (confirm('清空本机安装漏斗数据？此操作不可恢复。')) { clearInstallFunnel(); setTick(t => t + 1); } }} className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs border border-border text-muted-foreground hover:bg-muted transition-colors" title="清空本机漏斗数据">
            <RotateCcw size={13} />清空
          </button>
        </div>
      </div>

      {events.length === 0 ? (
        <p className="text-xs text-muted-foreground py-6 text-center">暂无安装行为数据——用户触发安装横幅/入口后，漏斗将在此实时呈现</p>
      ) : (
        <div className="mt-4 space-y-3">
          {rows.map(k => {
            const meta = STAGE_META[k];
            const n = counts[k];
            const barCls = k === 'install_complete' ? 'bg-green-500' : k === 'banner_dismiss' ? 'bg-amber-500' : 'bg-primary';
            return (
              <div key={k}>
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="font-medium">{meta.label} <span className="text-muted-foreground font-normal">· {meta.desc}</span></span>
                  <span className="tabular-nums text-muted-foreground">{n} 次{exposure > 0 && k !== 'banner_exposure' && k !== 'banner_dismiss' ? ` · 转化 ${pct(n)}%` : ''}</span>
                </div>
                <div className="h-2 rounded-full bg-muted overflow-hidden">
                  <div className={`h-full ${barCls} transition-all`} style={{ width: `${exposure > 0 ? Math.min(100, Math.round((n / Math.max(exposure, n, 1)) * 100)) : (n > 0 ? 100 : 0)}%` }} />
                </div>
              </div>
            );
          })}
          <p className="text-[11px] text-muted-foreground pt-1 border-t border-border">
            共 {events.length} 条事件记录；转化率以横幅曝光为基准计算；横幅关闭后 7 天冷却期内不重复自动曝光（主动入口不受限）。
          </p>
        </div>
      )}
    </div>
  );
}
