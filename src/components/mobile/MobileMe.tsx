/**
 * MobileMe — 移动端「我的」Tab
 *
 * 承载所有"可达但不抢占首屏"的入口：目标 / 项目 / 知识 / 报告 / 管理 / 隐私，
 * 以及个人卡片、主题、通知权限。阶段 2 在此追加"通知纪律"设置。
 *
 * 新增模块（整体业务 / Agent 协作 / 我的成长）单独成组、放在「工作」下方，
 * 入口受「新功能开关」控制：总开关关闭时整组不显示，本页回到原来的样子。
 *
 * 「系统」分组里的「帮助与更新说明」所有角色都能用，入口同样受同名开关控制。
 */
import { useState, type ReactNode } from 'react';
import { useStore } from '@/store/useStore';
import { getRoleLabel } from '@/lib/roleUtils';
import { themeDisplayName, useTheme } from '@/hooks/useTheme';
import { SeLayerSwitches } from '@/components/se2027/SeLayerSwitches';
import { UiDensityPicker } from '@/components/UiDensityPicker';
import { requestNotificationPermission, isNotificationSupported } from '@/lib/browserNotify';
import { loadPolicy, savePolicy, type NotifyPolicy } from '@/lib/notificationPolicy';
import { Target, FolderKanban, BookOpen, BarChart3, Settings, ShieldCheck, Sun, Moon, Bell, BellOff, ChevronRight, Sparkles, Workflow, Bot, Sprout, CircleHelp } from 'lucide-react';
import { useAssistantFeatures } from '@/lib/assistant/core';
import { VersionInfo } from '@/components/VersionInfo';
import { GrowthDrawer } from '@/components/assistant/AssistantPanels';
import { canOpenPage } from '@/lib/assistant/scope';

interface Props {
  onNavigate: (page: string) => void;
  onOpenAssistant?: () => void;
}

interface Entry { page: string; label: string; icon: ReactNode; accent: string }

const WORK_ENTRIES: Entry[] = [
  { page: 'goals', label: '目标', icon: <Target size={20} />, accent: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-900/30 dark:text-indigo-300' },
  { page: 'projects', label: '项目中心', icon: <FolderKanban size={20} />, accent: 'bg-blue-50 text-blue-600 dark:bg-blue-900/30 dark:text-blue-300' },
  { page: 'knowledge', label: '知识库', icon: <BookOpen size={20} />, accent: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-300' },
  { page: 'insight', label: '报告', icon: <BarChart3 size={20} />, accent: 'bg-amber-50 text-amber-600 dark:bg-amber-900/30 dark:text-amber-300' },
];

const SYSTEM_ENTRIES: Entry[] = [
  { page: 'admin', label: '管理中心', icon: <Settings size={20} />, accent: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300' },
  { page: 'privacy', label: '隐私与设置', icon: <ShieldCheck size={20} />, accent: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300' },
];

/** 「帮助与更新说明」：所有角色都能用，入口受同名开关控制 */
const HELP_ENTRY: Entry = { page: 'help', label: '帮助与更新说明', icon: <CircleHelp size={20} />, accent: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300' };

export function MobileMe({ onNavigate, onOpenAssistant }: Props) {
  const { state } = useStore();
  const { theme, toggleTheme } = useTheme();
  const [notifyPermission, setNotifyPermission] = useState<NotificationPermission | 'default'>(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'default');
  const [policy, setPolicy] = useState<NotifyPolicy>(() => loadPolicy());
  const features = useAssistantFeatures();
  const [showGrowth, setShowGrowth] = useState(false);
  const user = state.currentUser;
  // 个人聚焦：「管理中心」「整体业务」「Agent 协作」只对管理员开放；开关关闭时所有人都能看到这些入口
  const canOpen = (page: string) => canOpenPage(user, page);

  // 新增模块入口：跟随「管理中心 › 设置 › 新功能开关」
  const NEW_ENTRIES: Entry[] = [
    ...(features.master && features.on.biz && canOpen('biz') ? [{ page: 'biz', label: '整体业务', icon: <Workflow size={20} />, accent: 'bg-orange-50 text-orange-600 dark:bg-orange-900/30 dark:text-orange-300' }] : []),
    ...(features.master && features.on.agents && canOpen('agents') ? [{ page: 'agents', label: 'Agent 协作', icon: <Bot size={20} />, accent: 'bg-violet-50 text-violet-600 dark:bg-violet-900/30 dark:text-violet-300' }] : []),
    ...(features.master && features.on.grow ? [{ page: '__growth', label: '我的成长', icon: <Sprout size={20} />, accent: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-300' }] : []),
  ];

  const update = (patch: Partial<NotifyPolicy>) => setPolicy(prev => { const next = { ...prev, ...patch }; savePolicy(next); return next; });

  async function handleNotify() {
    const ok = await requestNotificationPermission();
    setNotifyPermission(ok ? 'granted' : 'denied');
  }

  return (
    <div className="space-y-4 pb-4">
      {/* 个人卡片 */}
      <section className="flex items-center gap-3 p-4 rounded-2xl bg-card border border-border" aria-label="个人信息">
        <div className="w-12 h-12 rounded-full bg-primary text-primary-foreground flex items-center justify-center text-lg font-bold shrink-0">
          {user?.avatar || user?.name?.charAt(0) || '?'}
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-base font-semibold truncate">{user?.name || '未登录'}</p>
          <p className="text-xs text-muted-foreground">{user ? [getRoleLabel(user.role), user.department].filter(Boolean).join(' · ') : ''}</p>
        </div>
        {onOpenAssistant && (
          <button onClick={onOpenAssistant} className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-full bg-primary/10 text-primary" aria-label="打开 AI 助手">
            <Sparkles size={14} /> AI 助手
          </button>
        )}
      </section>

      {/* 工作 */}
      <section aria-label="工作">
        <h3 className="text-xs font-semibold text-muted-foreground mb-2 px-1">工作</h3>
        <div className="grid grid-cols-2 gap-2.5">
          {WORK_ENTRIES.map(e => (
            <button key={e.page} onClick={() => onNavigate(e.page)} className="flex items-center gap-3 p-3 rounded-xl bg-card border border-border text-left active:bg-muted transition-colors">
              <span className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${e.accent}`}>{e.icon}</span>
              <span className="text-sm font-medium truncate">{e.label}</span>
            </button>
          ))}
        </div>
      </section>

      {/* 新增模块：受「新功能开关」控制，关闭后整组消失 */}
      {NEW_ENTRIES.length > 0 && (
        <section aria-label="新增模块" data-testid="mobile-new-modules">
          <h3 className="text-xs font-semibold mb-2 px-1 text-muted-foreground">新增模块</h3>
          <div className="grid grid-cols-2 gap-2.5">
            {NEW_ENTRIES.map(e => (
              <button key={e.page} onClick={() => (e.page === '__growth' ? setShowGrowth(true) : onNavigate(e.page))} className="flex items-center gap-3 p-3 rounded-xl bg-card border border-border text-left active:bg-muted transition-colors" data-testid={`mobile-nav-${e.page === '__growth' ? 'growth' : e.page}`}>
                <span className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${e.accent}`}>{e.icon}</span>
                <span className="text-sm font-medium truncate">{e.label}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* 系统 */}
      <section aria-label="系统">
        <h3 className="text-xs font-semibold text-muted-foreground mb-2 px-1">系统</h3>
        <div className="rounded-xl bg-card border border-border divide-y divide-border overflow-hidden">
          {[...SYSTEM_ENTRIES, ...(features.master && features.on.help ? [HELP_ENTRY] : [])].filter(e => canOpen(e.page)).map(e => (
            <button key={e.page} onClick={() => onNavigate(e.page)} className="w-full flex items-center gap-3 p-3 text-left active:bg-muted transition-colors" data-testid={`mobile-nav-${e.page}`}>
              <span className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${e.accent}`}>{e.icon}</span>
              <span className="text-sm flex-1">{e.label}</span>
              <ChevronRight size={16} className="text-muted-foreground/50" />
            </button>
          ))}
          {/* 版本号与检查更新（「版本号与检查更新」开关打开时显示） */}
          {features.master && features.on.verInfo && (
            <div className="p-2" data-testid="mobile-version-info">
              <VersionInfo />
            </div>
          )}
        </div>
      </section>

      {/* 偏好 */}
      <section aria-label="偏好">
        <h3 className="text-xs font-semibold text-muted-foreground mb-2 px-1">偏好</h3>
        <div className="rounded-xl bg-card border border-border divide-y divide-border overflow-hidden">
          <button onClick={toggleTheme} className="w-full flex items-center gap-3 p-3 text-left active:bg-muted transition-colors" aria-label="切换主题">
            <span className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              {theme === 'dark' ? <Moon size={18} /> : <Sun size={18} />}
            </span>
            <span className="text-sm flex-1">外观</span>
            <span className="text-xs text-muted-foreground">{themeDisplayName(theme)}</span>
          </button>
          {/* 文字大小：紧凑（默认）或舒适（2026-12-19 起） */}
          <div className="p-3" data-testid="mobile-ui-density">
            <UiDensityPicker />
          </div>
          {/* 施耐德2027 的图层开关：只在选了这个主题时显示。没有选时「我的」页面与原来完全一样 */}
          {theme === 'se2027' && (
            <div className="p-3" data-testid="mobile-se27-layers">
              <SeLayerSwitches />
            </div>
          )}
          {isNotificationSupported() && (
            <button onClick={handleNotify} className="w-full flex items-center gap-3 p-3 text-left active:bg-muted transition-colors" aria-label="开启消息通知">
              <span className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                {notifyPermission === 'granted' ? <Bell size={18} /> : <BellOff size={18} />}
              </span>
              <span className="text-sm flex-1">消息通知</span>
              <span className="text-xs text-muted-foreground">{notifyPermission === 'granted' ? '已开启' : notifyPermission === 'denied' ? '已被浏览器禁止' : '点击开启'}</span>
            </button>
          )}
        </div>
      </section>

      {/* 通知纪律：对标 Linear "实时但不是一直" */}
      <section aria-label="通知纪律">
        <h3 className="text-xs font-semibold text-muted-foreground mb-2 px-1">通知纪律</h3>
        <div className="rounded-xl bg-card border border-border divide-y divide-border overflow-hidden">
          <div className="flex items-center gap-3 p-3">
            <Moon size={18} className="text-slate-600 dark:text-slate-300 shrink-0" />
            <span className="text-sm flex-1">安静时段</span>
            <input type="time" value={policy.quietStart} onChange={e => update({ quietStart: e.target.value })} disabled={!policy.quietEnabled} className="text-xs border border-input rounded-lg px-2 py-1 bg-card disabled:opacity-50" aria-label="安静开始时间" />
            <span className="text-xs text-muted-foreground">至</span>
            <input type="time" value={policy.quietEnd} onChange={e => update({ quietEnd: e.target.value })} disabled={!policy.quietEnabled} className="text-xs border border-input rounded-lg px-2 py-1 bg-card disabled:opacity-50" aria-label="安静结束时间" />
            <Toggle checked={policy.quietEnabled} onChange={v => update({ quietEnabled: v })} label="安静时段开关" />
          </div>
          <button onClick={() => update({ digestEnabled: !policy.digestEnabled })} className="w-full flex items-center gap-3 p-3 text-left active:bg-muted transition-colors" role="switch" aria-checked={policy.digestEnabled} aria-label="每日摘要">
            <Bell size={18} className="text-slate-600 dark:text-slate-300 shrink-0" />
            <span className="flex-1">
              <span className="block text-sm">每日摘要</span>
              <span className="block text-[10px] text-muted-foreground">开启后通知不逐条弹出，打开应用时一次性呈现</span>
            </span>
            <Toggle checked={policy.digestEnabled} onChange={v => update({ digestEnabled: v })} label="每日摘要开关" />
          </button>
          <div className="flex items-center gap-3 p-3">
            <ShieldCheck size={18} className="text-slate-600 dark:text-slate-300 shrink-0" />
            <span className="text-sm flex-1">只接收</span>
            <select value={policy.minPriority} onChange={e => update({ minPriority: e.target.value as NotifyPolicy['minPriority'] })} className="text-xs border border-input rounded-lg px-2 py-1 bg-card" aria-label="最低通知优先级">
              <option value="low">全部</option>
              <option value="normal">重要及以上</option>
              <option value="important">仅紧急</option>
            </select>
          </div>
        </div>
        <p className="text-[10px] text-muted-foreground mt-1.5 px-1">安静时段内的通知不会丢失，会在时段结束后以摘要形式呈现。</p>
      </section>

      {showGrowth && <GrowthDrawer onClose={() => setShowGrowth(false)} />}
    </div>
  );
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button onClick={() => onChange(!checked)} role="switch" aria-checked={checked} aria-label={label} className={`relative w-10 h-6 rounded-full transition-colors shrink-0 ${checked ? 'bg-primary' : 'bg-muted-foreground/30'}`}>
      <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-4.5' : 'translate-x-0.5'}`} style={{ left: checked ? '18px' : '2px' }} />
    </button>
  );
}
