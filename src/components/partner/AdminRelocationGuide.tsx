/**
 * 「原来管理中心的页签现在在哪里」对照表 — 只在新布局（试用）显示，放在管理中心页面最上方
 *
 * 管理中心页面本身保持不变：这张表只是说明新布局（试用）下原来的各个页签分别在哪里。
 * 可以收起，收起状态记在这台设备上。
 */
import { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Compass } from 'lucide-react';

interface GuideRow {
  /** 原来管理中心里的页签 */
  from: string[];
  /** 新布局（试用）下在哪里 */
  to: string;
}

const GUIDE_ROWS: GuideRow[] = [
  { from: ['KPI'], to: '目标页的「指标」' },
  { from: ['团队', '风险雷达', '日程', '实时协作', '团队负载'], to: '工作台的「团队」标签' },
  { from: ['MCP工具', 'Agent审计', 'Agent市场', '自主执行', '自动化', '流程配置'], to: '「伙伴」' },
  { from: ['集成', '部署', '订阅计费', '隐私政策', '设置', '等保合规'], to: '本页（设置）' },
  { from: ['模板市场'], to: '项目中心新建项目时' },
  { from: ['工具箱'], to: '本页' },
  { from: ['复盘跟踪'], to: '工作台「团队」标签里的回顾' },
];

const COLLAPSED_KEY = 'tbh-admin-tab-guide-collapsed';

export function AdminRelocationGuide() {
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try { return localStorage.getItem(COLLAPSED_KEY) === '1'; } catch { return false; }
  });

  useEffect(() => {
    try {
      if (collapsed) localStorage.setItem(COLLAPSED_KEY, '1');
      else localStorage.removeItem(COLLAPSED_KEY);
    } catch { /* 存储不可用时只是不记住收起状态 */ }
  }, [collapsed]);

  return (
    <section className="flex-shrink-0 border-b border-border bg-card" data-testid="admin-tab-location-guide">
      <button
        type="button"
        aria-expanded={!collapsed}
        onClick={() => setCollapsed(value => !value)}
        className="w-full flex items-center gap-2 px-4 py-2 text-left text-xs font-medium text-foreground hover:bg-muted/50 transition-colors"
      >
        {collapsed ? <ChevronRight size={14} className="text-muted-foreground" /> : <ChevronDown size={14} className="text-muted-foreground" />}
        <Compass size={14} className="text-primary" />
        <span>原来管理中心的页签现在在哪里</span>
        <span className="font-normal text-muted-foreground">· 本页本身保持不变</span>
      </button>
      {!collapsed && (
        <div className="px-4 pb-3 space-y-2">
          <p className="text-xs text-muted-foreground">本页本身保持不变：下面的各个页签仍在原处，这张表只说明新布局（试用）下它们分别在哪里。</p>
          <dl className="grid grid-cols-1 lg:grid-cols-2 gap-x-8 gap-y-1.5">
            {GUIDE_ROWS.map((row, index) => (
              <div key={`${index}-${row.to}`} className="flex items-start gap-2 text-xs py-0.5">
                <dt className="flex flex-wrap gap-1 flex-1 min-w-0">
                  {row.from.map(name => (
                    <span key={name} className="rounded border border-border bg-muted px-1.5 py-0.5">{name}</span>
                  ))}
                </dt>
                <dd className="text-muted-foreground whitespace-nowrap pt-0.5">→ {row.to}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </section>
  );
}
